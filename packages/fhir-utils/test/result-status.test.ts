import { describe, expect, it } from 'vitest';
import { parseFhirPgxDiagnosticReport, parseHl7OruR01, type PgxCanonicalIngestionResult } from '../src/index';
import { makeSyntheticFhirResultBundle, makeSyntheticHl7OruR01 } from './fixtures/synthetic-fixtures';

const options = { receivedAt: '2026-12-01T14:35:00Z' };
const cyp2c19 = (result: PgxCanonicalIngestionResult) => result.findings.find((f) => f.gene === 'CYP2C19');

/** The report stays final; one entry of the bundle (3 = the CYP2C19 result, 1 = the panel) gets another status. */
function fhirWith(status: string | undefined, entry = 3) {
  const bundle = makeSyntheticFhirResultBundle();
  const resource = bundle.entry[entry]!.resource as Record<string, unknown>;
  if (status === undefined) delete resource.status;
  else resource.status = status;
  return parseFhirPgxDiagnosticReport(bundle, options);
}

/** The report stays final; the OBX segments named (2 gene, 3 genotype, 4 phenotype: the CYP2C19 group) get another OBX-11. */
function hl7With(status: string, setIds = ['2', '3', '4']) {
  let changed = 0;
  const segments = makeSyntheticHl7OruR01()
    .split('\r')
    .map((segment) => {
      const fields = segment.split('|');
      if (fields[0] !== 'OBX' || !setIds.includes(fields[1]!)) return segment;
      expect(fields[11]).toBe('F');
      fields[11] = status;
      changed += 1;
      return fields.join('|');
    });
  expect(changed).toBe(setIds.length);
  return parseHl7OruR01(segments.join('\r'), options);
}

describe('a result the laboratory has not released, inside a final report', () => {
  it.each([
    ['entered-in-error', 'entered-in-error'],
    ['cancelled', 'cancelled'],
    ['preliminary', 'preliminary'],
    ['registered', 'unknown'],
    [undefined, 'unknown'],
  ])('holds a FHIR observation with status %s', (status, stored) => {
    const res = fhirWith(status);
    expect(res.status).toBe('held');
    expect(res.holdReasons).toEqual([
      { code: 'unsupported-report-status', message: `Observation status "${stored}" is not final/amended/corrected.`, path: 'Observation/syn-obs-cyp2c19' },
    ]);
    expect(cyp2c19(res)?.status).toBe(stored);
  });

  it('holds a FHIR panel entered in error, though the results under it are final', () => {
    const res = fhirWith('entered-in-error', 1);
    expect(res.status).toBe('held');
    expect(res.holdReasons.map(({ code, path }) => [code, path])).toEqual([['unsupported-report-status', 'Observation/syn-panel-1']]);
  });

  it.each([
    ['X', 'cancelled'],
    ['P', 'preliminary'],
    ['D', 'unknown'],
    ['W', 'unknown'],
  ])('holds HL7 v2 results with OBX-11 %s', (status, stored) => {
    const res = hl7With(status);
    expect(res.status).toBe('held');
    expect(res.holdReasons.map(({ code, path }) => [code, path])).toEqual(['2', '3', '4'].map((id) => ['unsupported-report-status', `OBX[${id}]-11`]));
    expect(cyp2c19(res)?.status).toBe(stored);
  });

  // The phenotype segment after it is final, and must not hide the cancelled genotype.
  it('holds when only the HL7 v2 genotype segment is cancelled', () => {
    const res = hl7With('X', ['3']);
    expect(res.status).toBe('held');
    expect(res.holdReasons.map(({ code, path }) => [code, path])).toEqual([['unsupported-report-status', 'OBX[3]-11']]);
    expect(cyp2c19(res)?.status).toBe('cancelled');
  });
});

describe('a released result stays ready', () => {
  it.each(['final', 'amended', 'corrected'])('reads a FHIR observation with status %s', (status) => {
    const res = fhirWith(status);
    expect([res.status, cyp2c19(res)?.status]).toEqual(['ready', status]);
  });

  it.each([
    ['F', 'final'],
    ['C', 'corrected'],
    ['A', 'amended'],
    ['', 'final'], // left empty: the report's own status applies
  ])('reads HL7 v2 results with OBX-11 "%s"', (status, stored) => {
    const res = hl7With(status);
    expect([res.status, cyp2c19(res)?.status]).toEqual(['ready', stored]);
  });
});
