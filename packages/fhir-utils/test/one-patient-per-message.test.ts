import { describe, expect, it } from 'vitest';
import { parseFhirPgxDiagnosticReport, parseHl7OruR01, type PgxCanonicalIngestionResult } from '../src/index';
import { makeSyntheticFhirResultBundle, makeSyntheticHl7OruR01 } from './fixtures/synthetic-fixtures';

const options = { receivedAt: '2026-12-01T14:35:00Z' };
const codes = (res: PgxCanonicalIngestionResult) => res.holdReasons.map((h) => h.code);
const genes = (res: PgxCanonicalIngestionResult) => res.findings.map((f) => f.gene);
const OTHER = { reference: 'Patient/syn-pat-000002' };

// A test edits any part of the synthetic bundle.
type Loose = any;
/** Entries: 0 report, 1 panel, 2 method, 3 CYP2C19, 4 CYP2D6, 5 SLCO1B1, 6 PDF document. */
function fhir(edit: (resources: Loose[], bundle: Loose) => void) {
  const bundle: Loose = makeSyntheticFhirResultBundle();
  edit(
    bundle.entry.map((entry: Loose) => entry.resource),
    bundle,
  );
  return parseFhirPgxDiagnosticReport(bundle, options);
}

const PID = 'PID|1||syn-pat-000002^^^TELESPHOROS||SYNTHETIC^OTHER||19700101';
const OBR = 'OBR|2|syn-ord-0002|syn-fill-0002|51969-4^Genetic analysis report^LN|||20261201100000|||||||||||||||20261201143000|||F';
const CYP2C9 = ['OBX|20|CWE|48018-6^Gene Studied^LN|9|HGNC:2623^CYP2C9^HGNC||||||F', 'OBX|21|ST|84413-4^Genotype display name^LN|9|*3/*3||||||F'];
const hl7 = (edit: (lines: string[]) => string[]) => parseHl7OruR01(edit(makeSyntheticHl7OruR01().split('\r').filter(Boolean)).join('\r'), options);
/** Replaces text in the one segment that starts with `start`. */
const hl7With = (start: string, from: string, to: string) =>
  hl7((lines) => {
    expect(lines.filter((line) => line.startsWith(start) && line.includes(from))).toHaveLength(1);
    return lines.map((line) => (line.startsWith(start) ? line.replace(from, to) : line));
  });

describe('one HL7 v2 message is one patient and one order', () => {
  it.each([
    ['a second patient with results', (l: string[]) => [...l, PID, OBR, ...CYP2C9]],
    ['a second PID before the results', (l: string[]) => [...l.slice(0, 2), PID, ...l.slice(2)]],
    ['a second PID without an id', (l: string[]) => [...l, 'PID|2||', ...CYP2C9]],
    ['two messages joined', (l: string[]) => [...l, l[0]!.replace('MSG-SYN-0001', 'MSG-SYN-0002'), ...l.slice(1)]],
  ])('holds %s and stores no result', (_name, edit) => {
    const res = hl7(edit);
    expect([res.status, codes(res)]).toEqual(['held', ['malformed-payload']]);
    expect([res.patientReference, res.findings, res.auditAttachments]).toEqual([null, [], []]);
    expect(res.provenance.placerOrderNumber).toBe('syn-ord-2026-12-01-0001'); // so the hold shows on the first order
  });

  it.each([
    ['another placer number', OBR.replace('syn-fill-0002', 'syn-fill-9901')],
    ['another filler number', OBR.replace('syn-ord-0002', 'syn-ord-2026-12-01-0001')],
  ])('holds a second order with %s, and keeps the first', (_name, obr) => {
    const res = hl7((l) => [...l, obr, ...CYP2C9]);
    expect([res.status, codes(res)]).toEqual(['held', ['malformed-payload']]);
    expect([res.provenance.placerOrderNumber, res.provenance.fillerOrderNumber]).toEqual(['syn-ord-2026-12-01-0001', 'syn-fill-9901']);
  });

  it('reads the same patient and order repeated', () => {
    const res = hl7((l) => [...l, l[1]!, l[2]!, ...CYP2C9]);
    expect([res.status, genes(res)]).toEqual(['ready', ['CYP2C19', 'CYP2D6', 'CYP2C9']]);
  });
});

describe('one FHIR payload is one patient, one report and one order', () => {
  it('holds an observation of another patient and leaves it out', () => {
    const res = fhir((r) => (r[3].subject = OTHER));
    expect([res.status, codes(res), genes(res)]).toEqual(['held', ['malformed-payload'], ['CYP2D6', 'SLCO1B1']]);
  });

  it('holds a panel of another patient and leaves out every result under it', () => {
    const res = fhir((r) => (r[1].subject = OTHER));
    expect([res.status, res.findings]).toEqual(['held', []]);
    expect(codes(res)).toContain('malformed-payload');
  });

  it('holds a document of another patient and leaves it out', () => {
    const res = fhir((r) => (r[6].subject = OTHER));
    expect([res.status, codes(res), res.auditAttachments]).toEqual(['held', ['malformed-payload'], []]);
  });

  it.each([
    ['the same reference', { reference: 'Patient/syn-pat-000001' }],
    ['the id alone', { identifier: { value: 'syn-pat-000001' } }],
    ['the full URL of the same resource', { reference: 'urn:uuid:pat-1' }, true],
  ])('reads an observation that names the patient by %s', (_name, subject, withPatient = false) => {
    const res = fhir((r, bundle) => {
      if (withPatient) bundle.entry.push({ fullUrl: 'urn:uuid:pat-1', resource: { resourceType: 'Patient', id: 'syn-pat-000001' } });
      r[3].subject = subject;
    });
    expect([res.status, genes(res)]).toEqual(['ready', ['CYP2C19', 'CYP2D6', 'SLCO1B1']]);
  });

  it('holds a second report', () => {
    const res = fhir((r, bundle) => bundle.entry.push({ fullUrl: 'urn:uuid:rep-2', resource: { ...r[0], id: 'syn-dr-002', subject: OTHER } }));
    expect([res.status, codes(res)]).toEqual(['held', ['malformed-payload']]);
  });

  it.each([
    ['two placer numbers', (report: Loose) => report.identifier.push({ ...report.identifier[0], value: 'syn-ord-0002' })],
    [
      'two orders in basedOn',
      (report: Loose) => {
        report.identifier.shift();
        report.basedOn = [{ reference: 'ServiceRequest/1' }, { reference: 'ServiceRequest/2' }];
      },
    ],
  ])('holds a report with %s', (_name, edit) => {
    const res = fhir((r) => edit(r[0]));
    expect([res.status, codes(res)]).toEqual(['held', ['malformed-payload']]);
  });

  it.each([
    ['the report', (r: Loose[]) => r[0].result.push({ display: 'CYP2C9 result' })],
    ['the panel', (r: Loose[]) => r[1].hasMember.push({ display: 'CYP2C9 result' })],
  ])('holds a result that %s lists without a reference', (_name, edit) => {
    const res = fhir((r) => edit(r));
    expect([res.status, codes(res)]).toEqual(['held', ['malformed-payload']]);
  });
});

describe('a gene name that differs from the gene id', () => {
  const held = (res: PgxCanonicalIngestionResult) => {
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
    expect(genes(res)).not.toContain('CYP2D6');
  };
  const coding = (r: Loose[]) => r[4].component[0].valueCodeableConcept;

  it.each(['CYP2C19 *1/*2x2', 'CYP1A2 *1/*2x2', 'HLA-B*57:01'])('holds the genotype "%s" sent for CYP2D6', (text) => {
    held(fhir((r) => (r[4].valueCodeableConcept = { text })));
    held(hl7With('OBX|6|', '*1/*2x2', text));
  });

  it('holds a phenotype that names another gene', () => {
    held(fhir((r) => (r[4].component[2].valueCodeableConcept = { text: 'CYP2C19 Ultrarapid Metabolizer' })));
    held(hl7With('OBX|8|', 'Ultrarapid', 'CYP2C19 Ultrarapid'));
    held(
      fhir((r) => {
        r[4].code.coding[0].code = '53040-2';
        r[4].valueCodeableConcept = { text: 'CYP2C19 Ultrarapid Metabolizer' };
        r[4].component.pop();
      }),
    );
  });

  it('holds a genotype component that names another gene, though its stars agree', () => {
    held(fhir((r) => r[4].component.push({ code: { coding: [{ system: 'http://loinc.org', code: '84413-4' }] }, valueString: 'CYP2C19 *1/*2x2' })));
  });

  it('holds a gene id sent with the name of another gene', () => {
    held(fhir((r) => (coding(r).coding[0].display = 'CYP2C19')));
    held(fhir((r) => (coding(r).text = 'CYP2C19')));
    held(fhir((r) => coding(r).coding.push({ system: 'http://www.genenames.org', code: 'HGNC:2621' })));
    held(hl7With('OBX|5|', 'HGNC:2625^CYP2D6', 'HGNC:2625^CYP2C19'));
    held(hl7With('OBX|5|', 'CYP2D6^HGNC', 'CYP2D6^HGNC^X1^CYP2C19^L'));
  });

  it('reads the right name, a full name and an rs number', () => {
    for (const text of ['CYP2D6 *1/*2x2', '*1/*2x2']) {
      expect(fhir((r) => (r[4].valueCodeableConcept = { text })).status).toBe('ready');
      expect(hl7With('OBX|6|', '*1/*2x2', text).status).toBe('ready');
    }
    expect(fhir((r) => (coding(r).coding[0].display = 'cytochrome P450 family 2 subfamily D member 6')).status).toBe('ready');
    const vkorc1 = hl7((l) => [...l, 'OBX|20|CWE|48018-6^x^LN|9|HGNC:23663^VKORC1^HGNC||||||F', 'OBX|21|ST|84413-4^x^LN|9|rs9923231 C/T||||||F']);
    expect([vkorc1.status, genes(vkorc1)]).toEqual(['ready', ['CYP2C19', 'CYP2D6', 'VKORC1']]);
  });
});

describe('the assay behind the results', () => {
  it('holds notes that name two genome versions', () => {
    for (const res of [fhir((r) => (r[3].note = [{ text: 'GRCh37 used for this result.' }])), hl7With('NTE|2|', 'CYP2C19 alleles', 'GRCh37: CYP2C19 alleles')]) {
      expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
    }
  });

  it('reads one genome version, also when only the report note names it', () => {
    const res = fhir((r) => (r[3].note = [{ text: 'grch38 alleles *2, *3, *17 tested.' }]));
    expect([res.status, res.assay.referenceAssembly]).toEqual(['ready', 'GRCh38']);
    expect(fhir((r) => delete r[3].note).assay.referenceAssembly).toBe('GRCh38');
  });

  it('holds a withdrawn method and does not store it', () => {
    for (const res of [fhir((r) => (r[2].status = 'entered-in-error')), hl7With('OBX|1|', '||||||F', '||||||X')]) {
      expect([res.status, codes(res), res.assay.method]).toEqual(['held', ['unsupported-report-status'], null]);
    }
  });
});
