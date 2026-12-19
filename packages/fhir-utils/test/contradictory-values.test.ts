import { describe, expect, it } from 'vitest';
import { parseFhirPgxDiagnosticReport, parseHl7OruR01, type PgxCanonicalIngestionResult } from '../src/index';
import { makeSyntheticFhirResultBundle, makeSyntheticHl7OruR01 } from './fixtures/synthetic-fixtures';

const options = { receivedAt: '2026-12-01T14:35:00Z' };
const loinc = (code: string) => ({ coding: [{ system: 'http://loinc.org', code }] });
const hgnc = (code: string) => ({ coding: [{ system: 'http://www.genenames.org', code }] });
const codes = (res: PgxCanonicalIngestionResult) => res.holdReasons.map((h) => h.code);
const of = (res: PgxCanonicalIngestionResult, gene: string) => res.findings.find((f) => f.gene === gene);

interface TestObservation {
  valueCodeableConcept?: unknown;
  component: Record<string, unknown>[];
}

/** Edits the CYP2D6 observation: own value *1/*2x2; components gene, copy number 3, phenotype Ultrarapid Metabolizer. */
function fhir(edit: (observation: TestObservation) => void) {
  const bundle = makeSyntheticFhirResultBundle();
  edit(bundle.entry[4]!.resource as unknown as TestObservation);
  return parseFhirPgxDiagnosticReport(bundle, options);
}

/** Replaces the segment that starts with `start` (OBX 5 gene, 6 genotype, 7 copy number, 8 phenotype: the CYP2D6 group). */
function hl7(changes: Record<string, (segment: string) => string[]>) {
  const used = new Set<string>();
  const segments = makeSyntheticHl7OruR01()
    .split('\r')
    .flatMap((segment) => {
      const start = Object.keys(changes).find((key) => segment.startsWith(key));
      if (!start) return [segment];
      used.add(start);
      return changes[start]!(segment);
    });
  expect([...used].sort()).toEqual(Object.keys(changes).sort());
  return parseHl7OruR01(segments.join('\r'), options);
}

const plainGenotype = { 'OBX|6|': (s: string) => [s.replace('*1/*2x2', '*1/*2')] };
const hl7Copies = (value: string) => hl7({ ...plainGenotype, 'OBX|7|': (s) => [s.replace('|3||', `|${value}||`)] });
const fhirCopies = (value: Record<string, unknown>) =>
  fhir((o) => {
    o.valueCodeableConcept = { text: '*1/*2' };
    o.component[1] = { code: loinc('82155-3'), ...value };
  });

describe('two different genes in one result', () => {
  it('holds in FHIR and files the genotype under neither gene', () => {
    const res = fhir((o) => o.component.push({ code: loinc('48018-6'), valueCodeableConcept: hgnc('HGNC:2623') }));
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
    expect(res.findings.map((f) => f.gene)).toEqual(['CYP2C19', 'SLCO1B1']);
  });

  it('holds in HL7 v2 and files the genotype under neither gene', () => {
    const res = hl7({ 'OBX|5|': (s) => [s, s.replace('HGNC:2625^CYP2D6', 'HGNC:2623^CYP2C9')] });
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
    expect(res.findings.map((f) => f.gene)).toEqual(['CYP2C19']);
  });

  it('reads the same gene named twice, by id and by symbol', () => {
    const inFhir = fhir((o) => o.component.push({ code: loinc('48018-6'), valueString: 'CYP2D6' }));
    const inHl7 = hl7({ 'OBX|5|': (s) => [s, s.replace('HGNC:2625^CYP2D6^HGNC', 'CYP2D6')] });
    for (const res of [inFhir, inHl7]) expect([res.status, of(res, 'CYP2D6')?.copyNumber]).toEqual(['ready', 3]);
  });
});

describe('two different values in one result', () => {
  it.each([
    ['two genotype components', ['*1/*2x2', '*4/*4']],
    ['a genotype component that differs from the value of the observation', ['*4/*4']],
  ])('holds FHIR with %s', (_name, genotypes) => {
    const res = fhir((o) => o.component.push(...genotypes.map((valueString) => ({ code: loinc('84413-4'), valueString }))));
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
  });

  it('reads the same FHIR genotype written with and without the gene name', () => {
    const res = fhir((o) => o.component.push({ code: loinc('84413-4'), valueString: 'CYP2D6 *1/*2x2' }));
    expect(res.status).toBe('ready');
  });

  it('holds two phenotypes in both channels, and keeps the first', () => {
    const inFhir = fhir((o) => o.component.push({ code: loinc('53040-2'), valueString: 'Poor Metabolizer' }));
    const inHl7 = hl7({ 'OBX|8|': (s) => [s, s.replace('Ultrarapid', 'Poor')] });
    for (const res of [inFhir, inHl7]) {
      expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
      expect(of(res, 'CYP2D6')?.labPhenotype).toBe('Ultrarapid Metabolizer');
    }
  });

  it('holds a FHIR phenotype observation whose component states another phenotype', () => {
    const res = fhir((o) => {
      Object.assign(o, { code: loinc('53040-2'), valueCodeableConcept: { text: 'Poor Metabolizer' } });
      o.component.push({ code: loinc('84413-4'), valueString: '*1/*2x2' });
    });
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
  });

  it('holds two phenotypes for one gene in separate FHIR results', () => {
    const bundle = makeSyntheticFhirResultBundle();
    const second = structuredClone(bundle.entry[4]!);
    second.fullUrl = 'urn:uuid:obs-cyp2d6-second';
    Object.assign(second.resource, { id: 'syn-obs-cyp2d6-second' });
    (second.resource as unknown as TestObservation).component[2] = { code: loinc('53040-2'), valueString: 'Poor Metabolizer' };
    bundle.entry.push(second);
    (bundle.entry[1]!.resource as { hasMember: unknown[] }).hasMember.push({ reference: 'Observation/syn-obs-cyp2d6-second' });
    const res = parseFhirPgxDiagnosticReport(bundle, options);
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
  });

  it('holds two phenotypes for one gene in separate HL7 v2 results', () => {
    const res = hl7({
      'OBX|8|': (s) => [
        s,
        ...['OBX|10|CWE|48018-6^x^LN|3|HGNC:2625^CYP2D6', 'OBX|11|ST|84413-4^x^LN|3|*1/*2x2', 'OBX|12|ST|53040-2^x^LN|3|Poor Metabolizer'].map((x) => `${x}||||||F`),
      ],
    });
    expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
  });

  it('holds two copy numbers in both channels, and keeps the first', () => {
    const inFhir = fhir((o) => {
      o.valueCodeableConcept = { text: '*1/*2' };
      o.component.push({ code: loinc('82155-3'), valueInteger: 2 });
    });
    const inHl7 = hl7({ ...plainGenotype, 'OBX|7|': (s) => [s, s.replace('|3||', '|2||')] });
    for (const res of [inFhir, inHl7]) {
      expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
      expect(of(res, 'CYP2D6')?.copyNumber).toBe(3);
    }
  });

  it('holds two variants when no genotype was sent', () => {
    const [first, second] = ['NC_000022.11:g.42128945C>T', 'NC_000022.11:g.42126611C>G'];
    const inFhir = fhir((o) => {
      delete o.valueCodeableConcept;
      o.component = [o.component[0]!, ...[first, second].map((valueString) => ({ code: loinc('81290-9'), valueString }))];
    });
    const inHl7 = hl7({ 'OBX|6|': () => [first, second].map((v, i) => `OBX|${10 + i}|ST|81290-9^x^LN|2|${v}||||||F`), 'OBX|7|': () => [] });
    for (const res of [inFhir, inHl7]) expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
  });

  it('reads a value sent twice', () => {
    const inFhir = fhir((o) => o.component.push({ ...o.component[1]! }, { code: loinc('53040-2'), valueString: 'ultrarapid  metabolizer' }));
    const inHl7 = hl7({ 'OBX|7|': (s) => [s, s], 'OBX|8|': (s) => [s, s.replace('Ultrarapid', 'ULTRARAPID')] });
    for (const res of [inFhir, inHl7]) expect(res.status).toBe('ready');
  });
});

describe('a copy number that is not an exact count', () => {
  it.each(['>=3', '3+', '3 or more', '2.6', '25', '-1', 'three', '3~2', ''])('holds HL7 v2 "%s" and stores none', (value) => {
    const res = hl7Copies(value);
    expect([res.status, codes(res), of(res, 'CYP2D6')?.copyNumber]).toEqual(['held', ['ambiguous-or-unresolved-call'], null]);
  });

  it.each([
    [{ valueQuantity: { value: 2.6 } }],
    [{ valueQuantity: { value: 3, comparator: '>=' } }],
    [{ valueString: '>=3' }],
    [{ valueRange: { low: { value: 3 } } }],
    [{ valueInteger: 25 }],
    [{ dataAbsentReason: { text: 'Not determined' } }],
  ])('holds FHIR %j and stores none', (value) => {
    const res = fhirCopies(value);
    expect([res.status, codes(res), of(res, 'CYP2D6')?.copyNumber]).toEqual(['held', ['ambiguous-or-unresolved-call'], null]);
  });

  it.each(['3', '3.0'])('reads HL7 v2 "%s"', (value) => {
    const res = hl7Copies(value);
    expect([res.status, of(res, 'CYP2D6')?.copyNumber]).toEqual(['ready', 3]);
  });

  it.each([[{ valueInteger: 3 }], [{ valueQuantity: { value: 3 } }]])('reads FHIR %j', (value) => {
    const res = fhirCopies(value);
    expect([res.status, of(res, 'CYP2D6')?.copyNumber]).toEqual(['ready', 3]);
  });
});

describe('a genotype and a copy number', () => {
  const both = (genotype: string, copies: number) => [
    fhir((o) => {
      o.valueCodeableConcept = { text: genotype };
      o.component[1]!.valueInteger = copies;
    }),
    hl7({ 'OBX|6|': (s) => [s.replace('*1/*2x2', genotype)], 'OBX|7|': (s) => [s.replace('|3||', `|${copies}||`)] }),
  ];

  it('hold when they disagree', () => {
    for (const res of both('*1/*2x2', 2)) expect([res.status, codes(res)]).toEqual(['held', ['conflicting-target-calls']]);
  });

  // *5 is a deleted gene, and joined alleles count more than one copy: the xN in the text does not give the total.
  it.each([
    ['*1/*2x2', 3],
    ['*1/*2', 3],
    ['*2x2/*5', 2],
    ['*5/*2x2', 2],
    ['*1/*36+10x2', 4],
  ])('are read when %s comes with %i copies', (genotype, copies) => {
    for (const res of both(genotype, copies)) expect([res.status, of(res, 'CYP2D6')?.copyNumber]).toEqual(['ready', copies]);
  });
});

describe('a FHIR value under a code that is not LOINC', () => {
  it.each([
    ['a code of the laboratory', { coding: [{ system: 'https://syn-lab.example/codes', code: 'CNV' }] }],
    ['no code', undefined],
  ])('holds a component with %s', (_name, code) => {
    const res = fhir((o) => {
      o.component[1]!.code = code;
    });
    expect([res.status, codes(res)]).toEqual(['held', ['unrecognized-loinc-code']]);
  });

  it('reads a component that carries a LOINC code beside the code of the laboratory', () => {
    const res = fhir((o) => {
      o.component[1]!.code = { coding: [{ system: 'https://syn-lab.example/codes', code: 'CNV' }, ...loinc('82155-3').coding] };
    });
    expect([res.status, of(res, 'CYP2D6')?.copyNumber]).toEqual(['ready', 3]);
  });
});

describe('the time of an HL7 v2 report', () => {
  const times = (msh7: string, obr7: string, obr22: string) => {
    const set = (segment: string, values: Record<number, string>) => [
      segment
        .split('|')
        .map((field, i) => values[i] ?? field)
        .join('|'),
    ];
    return hl7({ 'MSH|': (s) => set(s, { 6: msh7 }), 'OBR|': (s) => set(s, { 7: obr7, 22: obr22 }) });
  };

  it('holds when no time was sent', () => {
    const res = times('', '', '');
    expect([res.status, codes(res), res.provenance.issuedAt]).toEqual(['held', ['missing-provenance'], null]);
  });

  it.each([
    ['20261201143000', '20261201100000', '20261201142000', '20261201142000'],
    ['20261201143000', '20261201100000', '', '20261201143000'],
    ['', '20261201100000', '', '20261201100000'],
  ])('reads MSH-7 "%s", OBR-7 "%s", OBR-22 "%s" as %s', (msh7, obr7, obr22, issuedAt) => {
    const res = times(msh7, obr7, obr22);
    expect([res.status, res.provenance.issuedAt]).toEqual(['ready', issuedAt]);
  });
});
