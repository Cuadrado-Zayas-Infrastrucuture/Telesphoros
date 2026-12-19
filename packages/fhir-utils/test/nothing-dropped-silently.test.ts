import { describe, expect, it } from 'vitest';
import { parseFhirPgxDiagnosticReport, parseHl7OruR01, type PgxCanonicalIngestionResult } from '../src/index';
import { makeSyntheticFhirResultBundle, makeSyntheticHl7OruR01, SYNTHETIC_PDF_BASE64 } from './fixtures/synthetic-fixtures';

type Json = Record<string, unknown>;

const options = { receivedAt: '2026-12-01T14:35:00Z' };
const loinc = (code: string) => ({ coding: [{ system: 'http://loinc.org', code }] });
const holds = (res: PgxCanonicalIngestionResult) => res.holdReasons.map(({ code, path }) => [code, path]);
const genes = (res: PgxCanonicalIngestionResult) => res.findings.map((f) => f.gene);

/** Entries: 0 report, 1 panel, 2 method, 3 CYP2C19, 4 CYP2D6, 5 SLCO1B1, 6 document. */
function fhir(edit: (entries: Json[], push: (resource: Json) => void) => void) {
  const bundle = makeSyntheticFhirResultBundle() as unknown as { entry: { resource: Json }[] };
  edit(
    bundle.entry.map((e) => e.resource),
    (resource) => bundle.entry.push({ resource }),
  );
  return parseFhirPgxDiagnosticReport(bundle, options);
}

/** Replaces the one segment that starts with `start`. */
function hl7(start: string, change: (segment: string) => string[]) {
  const segments = makeSyntheticHl7OruR01().split('\r');
  expect(segments.filter((s) => s.startsWith(start))).toHaveLength(1);
  return parseHl7OruR01(segments.flatMap((s) => (s.startsWith(start) ? change(s) : [s])).join('\r'), options);
}

const noteInBoth = (text: string) => [fhir(([report]) => (report!.note = [{ text }])), hl7('NTE|1|', () => [`NTE|1|L|${text}`])];
const notesInBoth = (count: number) => {
  const texts = Array.from({ length: count }, (_, i) => `Synthetic limitation ${i + 1}.`);
  return [fhir(([report]) => (report!.note = texts.map((text) => ({ text })))), hl7('NTE|1|', () => texts.map((text, i) => `NTE|${i + 1}|L|${text}`))];
};

describe('long text', () => {
  it('reads a note of 4000 characters whole, in both channels', () => {
    const text = 'x'.repeat(4000);
    for (const res of noteInBoth(text)) expect([res.status, res.assay.limitations[0]]).toEqual(['ready', text]);
  });

  it('reads 90 notes, in both channels', () => {
    for (const res of notesInBoth(90)) {
      expect(res.status).toBe('ready');
      expect(res.assay.limitations).toEqual(expect.arrayContaining(['Synthetic limitation 1.', 'Synthetic limitation 90.']));
    }
  });

  it('holds a longer note with the reason, stores no result, and keeps the order number and the patient', () => {
    for (const res of noteInBoth('x'.repeat(4001))) {
      expect(res.status).toBe('held');
      expect(res.holdReasons).toEqual([
        { code: 'malformed-payload', message: 'assay.limitations.0 is over the limit of 4000 characters. No result was stored.', path: 'assay.limitations.0' },
      ]);
      expect(res.provenance).toMatchObject({ placerOrderNumber: 'syn-ord-2026-12-01-0001', fillerOrderNumber: 'syn-fill-9901', reportStatus: 'final' });
      expect([res.patientReference?.replace('Patient/', ''), res.findings, res.auditAttachments, res.assay.limitations]).toEqual(['syn-pat-000001', [], [], []]);
    }
  });

  it('holds more notes than can be stored', () => {
    for (const res of notesInBoth(101)) {
      expect([res.status, res.holdReasons.at(-1)?.message]).toEqual(['held', 'assay.limitations is over the limit of 100 entries. No result was stored.']);
    }
  });

  it('holds a gene or genotype too long to quote, and shortens the quote', () => {
    const long = 'G'.repeat(400);
    const results = [
      fhir((r) => (r[3]!.valueCodeableConcept = { text: `*1/${long}` })),
      fhir((r) => ((r[3]!.component as Json[])[0]!.valueCodeableConcept = { text: long })),
      hl7('OBX|3|', (s) => [s.replace('*1/*2', `*1/${long}`)]),
      hl7('OBX|2|', (s) => [s.replace('HGNC:2621^CYP2C19^HGNC', long)]),
    ];
    expect(results.map((res) => [res.status, res.holdReasons[0]?.code])).toEqual([
      ['held', 'invalid-diplotype-format'],
      ['held', 'unrecognized-gene'],
      ['held', 'invalid-diplotype-format'],
      ['held', 'unrecognized-gene'],
    ]);
    for (const res of results) {
      expect(res.holdReasons[0]!.message).toMatch(/…$/);
      expect(genes(res)).toContain('CYP2D6'); // the other results are still shown
    }
  });

  it('holds an order number or patient too long to store, without keeping it', () => {
    const long = 'p'.repeat(121);
    for (const res of [fhir(([report]) => (report!.subject = { reference: long })), hl7('PID|', (s) => [s.replace('syn-pat-000001', long)])]) {
      expect([res.status, res.patientReference, holds(res)]).toEqual(['held', null, [['malformed-payload', 'patientReference']]]);
    }
    const order = hl7('OBR|', (s) => [s.replace('syn-ord-2026-12-01-0001', long)]);
    expect([order.status, order.provenance.placerOrderNumber, order.provenance.fillerOrderNumber]).toEqual(['held', null, 'syn-fill-9901']);
  });
});

describe('a FHIR result the report does not list', () => {
  it('holds when the panel leaves out a result that is in the bundle', () => {
    const res = fhir((r) => (r[1]!.hasMember = (r[1]!.hasMember as Json[]).filter((m) => m.reference !== 'Observation/syn-obs-cyp2d6')));
    expect([res.status, holds(res), genes(res)]).toEqual(['held', [['malformed-payload', 'Observation/syn-obs-cyp2d6']], ['CYP2C19', 'SLCO1B1']]);
  });

  it('holds when a listed result names members that only a panel may have', () => {
    const res = fhir((r, push) => {
      push({ ...structuredClone(r[3]!), id: 'syn-obs-under' });
      r[3]!.hasMember = [{ reference: 'Observation/syn-obs-under' }];
    });
    expect([res.status, holds(res)]).toEqual(['held', [['malformed-payload', 'Observation/syn-obs-under']]]);
  });

  it('holds one contained in the report, sent alone or in a bundle', () => {
    const contained = { resourceType: 'Observation', id: 'inside', status: 'final', code: loinc('84413-4') };
    const inBundle = fhir(([report]) => (report!.contained = [contained]));
    const bundle = makeSyntheticFhirResultBundle();
    const [report, ...others] = bundle.entry.map((e) => e.resource as Json);
    const alone = parseFhirPgxDiagnosticReport({ ...report, contained: [...others, contained] }, options);
    for (const res of [inBundle, alone]) expect([res.status, holds(res)]).toEqual(['held', [['malformed-payload', 'Observation/inside']]]);
  });

  it('reads a result listed by its full address', () => {
    const res = fhir((r) => ((r[1]!.hasMember as Json[])[1] = { reference: 'urn:uuid:obs-cyp2d6' }));
    expect([res.status, genes(res)]).toEqual(['ready', ['CYP2C19', 'CYP2D6', 'SLCO1B1']]);
  });
});

describe('the PharmVar version', () => {
  it('is read from the main note of a FHIR report', () => {
    const res = fhir((r) => [3, 4].forEach((i) => delete r[i]!.note));
    expect([res.status, res.assay.nomenclatureVersion]).toEqual(['ready', 'PharmVar v6.1']);
  });

  it('holds when two notes name different versions, in both channels', () => {
    const inFhir = fhir((r) => (r[4]!.note = [{ text: 'PharmVar v5.2 was used for CYP2D6.' }]));
    const inHl7 = hl7('NTE|2|', () => ['NTE|2|L|PharmVar v5.2 was used for CYP2C19.']);
    expect([inFhir, inHl7].map((res) => [res.status, holds(res)])).toEqual([
      ['held', [['conflicting-target-calls', 'DiagnosticReport.note']]],
      ['held', [['conflicting-target-calls', 'NTE']]],
    ]);
  });

  it.each(['PharmVar 6.1', 'pharmvar V6.1', 'PharmVar v6.1.0'])('takes %s as the same version', (name) => {
    for (const res of [fhir((r) => (r[4]!.note = [{ text: `${name} was used.` }])), hl7('NTE|2|', () => [`NTE|2|L|${name} was used.`])]) {
      expect([res.status, res.assay.nomenclatureVersion]).toEqual(['ready', 'PharmVar v6.1']);
    }
  });
});

describe('the assay method', () => {
  const second = (text: string, status = 'final') => ({ resourceType: 'Observation', id: 'syn-method-2', status, code: loinc('81304-8'), valueString: text });
  const withSecond = (text: string, status?: string) =>
    fhir((r, push) => {
      push(second(text, status));
      (r[0]!.result as Json[]).push({ reference: 'Observation/syn-method-2' });
    });
  const segment = (text: string) => hl7('OBX|1|', (s) => [s, s.replace('OBX|1|', 'OBX|10|').replace('Targeted NGS + TaqMan CNV (Synthetic)', text)]);

  it('holds two different methods in both channels, and keeps the first', () => {
    const [inFhir, inHl7] = [withSecond('Another method'), segment('Another method')];
    expect([inFhir.status, holds(inFhir), inFhir.assay.method]).toEqual([
      'held',
      [['conflicting-target-calls', 'Observation/syn-method-2']],
      'Targeted NGS + TaqMan CYP2D6 CNV (Synthetic)',
    ]);
    expect([inHl7.status, holds(inHl7), inHl7.assay.method]).toEqual(['held', [['conflicting-target-calls', 'OBX[10]-5']], 'Targeted NGS + TaqMan CNV (Synthetic)']);
  });

  it('reads the same method sent twice, and keeps the first wording', () => {
    const [inFhir, inHl7] = [withSecond('targeted NGS + TaqMan CYP2D6  CNV (Synthetic)'), segment('targeted ngs + TaqMan CNV (Synthetic)')];
    expect([inFhir.status, inFhir.assay.method]).toEqual(['ready', 'Targeted NGS + TaqMan CYP2D6 CNV (Synthetic)']);
    expect([inHl7.status, inHl7.assay.method]).toEqual(['ready', 'Targeted NGS + TaqMan CNV (Synthetic)']);
  });

  it('lets the report name one method for results that each name their own', () => {
    const res = fhir((r) => {
      r[3]!.method = { text: 'Targeted NGS' };
      r[4]!.method = { text: 'TaqMan CNV' };
    });
    expect([res.status, res.assay.method]).toEqual(['ready', 'Targeted NGS + TaqMan CYP2D6 CNV (Synthetic)']);
  });

  it.each([
    ['the method of the observation', (o: Json, text: string) => (o.method = { text })],
    ['a method component', (o: Json, text: string) => (o.component as Json[]).push({ code: loinc('81304-8'), valueString: text })],
  ])('holds results with different methods when the report names none: %s', (_name, set) => {
    const only = (texts: [string, string]) =>
      fhir((r) => {
        r[0]!.result = [{ reference: 'Observation/syn-panel-1' }];
        r[2]!.resourceType = 'Basic'; // the report's own method is not in the payload
        set(r[3]!, texts[0]);
        set(r[4]!, texts[1]);
      });
    const [different, same] = [only(['Targeted NGS', 'TaqMan CNV']), only(['Targeted NGS', 'targeted NGS'])];
    expect([different.status, holds(different), different.assay.method]).toEqual(['held', [['conflicting-target-calls', 'DiagnosticReport.result']], 'Targeted NGS']);
    expect([same.status, same.assay.method]).toEqual(['ready', 'Targeted NGS']);
  });
});

describe('the code stored with an HL7 v2 result', () => {
  const codeOf = (res: PgxCanonicalIngestionResult, gene: string) => {
    const finding = res.findings.find((f) => f.gene === gene);
    return [finding?.reportedCall?.kind, finding?.loincCode];
  };

  it('is the code the laboratory sent the value under', () => {
    expect(codeOf(parseHl7OruR01(makeSyntheticHl7OruR01(), options), 'CYP2D6')).toEqual(['diplotype', '84413-4']);
    expect(
      codeOf(
        hl7('OBX|6|', () => []),
        'CYP2D6',
      ),
    ).toEqual(['copy-number', '82155-3']);
    const variant = hl7('OBX|3|', () => ['OBX|3|ST|81290-9^Genomic DNA change (gHGVS)^LN|1|NC_000010.11:g.94781859G>A||||||F']);
    expect(codeOf(variant, 'CYP2C19')).toEqual(['variant', '81290-9']);
  });

  it('is the phenotype code when the laboratory sent only a phenotype, which holds', () => {
    const res = hl7('OBX|3|', () => []);
    expect([res.status, codeOf(res, 'CYP2C19')]).toEqual(['held', [undefined, '53040-2']]);
  });
});

describe('a PDF with no content in the message', () => {
  it.each([
    ['only a link', { url: 'https://syn-lab.example/report.pdf' }],
    ['no data', {}],
    ['data that is not base64', { data: '====' }],
  ])('holds FHIR with %s', (_name, content) => {
    const attachment = { contentType: 'application/pdf', ...content };
    const inDocument = fhir((r) => (r[6]!.content = [{ attachment }]));
    const inReport = fhir(([report]) => (report!.presentedForm = [attachment]));
    expect([inDocument.status, holds(inDocument), inDocument.auditAttachments]).toEqual(['held', [['malformed-payload', 'DocumentReference/syn-pdf-001']], []]);
    expect([inReport.status, holds(inReport)]).toEqual(['held', [['malformed-payload', 'DiagnosticReport.presentedForm[0]']]]);
  });

  it('holds HL7 v2 when the data is empty or not base64', () => {
    for (const data of ['', '====']) {
      const res = hl7('OBX|9|', (s) => [s.replace(SYNTHETIC_PDF_BASE64, data)]);
      expect([res.status, holds(res), res.auditAttachments]).toEqual(['held', [['malformed-payload', 'OBX[9]-5']], []]);
    }
  });

  it('reads a PDF sent with both its data and a link', () => {
    const res = fhir((r) => ((r[6]!.content as { attachment: Json }[])[0]!.attachment.url = 'https://syn-lab.example/report.pdf'));
    expect([res.status, res.auditAttachments.length]).toEqual(['ready', 1]);
  });
});
