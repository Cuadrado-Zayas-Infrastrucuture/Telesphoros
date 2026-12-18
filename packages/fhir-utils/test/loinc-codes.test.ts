import { describe, expect, it } from 'vitest';
import { ALLOWLISTED_OBSERVATION_LOINC_CODES, parseFhirPgxDiagnosticReport, parseHl7OruR01, PGX_LOINC_CODES } from '../src/index';
import { makeSyntheticFhirResultBundle, makeSyntheticHl7OruR01 } from './fixtures/synthetic-fixtures';

const options = { receivedAt: '2026-12-01T14:35:00Z' };
const loinc = (code: string) => ({ coding: [{ system: 'http://loinc.org', code }] });

/** Codes the readers once gave another meaning, with what LOINC publishes for each. */
const MISUSED = [
  ['53037-8', 'Genetic variation clinical significance [Imp]', 'Pathogenic'],
  ['81252-9', 'Discrete genetic variant', 'Synthetic variant'],
  ['81263-6', 'Complex variant type', 'Synthetic complex variant'],
  ['82309-6', 'Basis for allelic phase [Type]', 'Synthetic phase basis'],
  ['82122-3', 'Variant coding system [Identifier]', 'Synthetic coding system'],
] as const;

/** One more component on the CYP2C19 observation. */
function fhirWith(code: string, value: Record<string, unknown>) {
  const bundle = makeSyntheticFhirResultBundle();
  (bundle.entry[3]!.resource as { component: unknown[] }).component.push({ code: loinc(code), ...value });
  return parseFhirPgxDiagnosticReport(bundle, options);
}

/** One more OBX in the CYP2C19 group. */
const hl7With = (code: string, value: string) => parseHl7OruR01(`${makeSyntheticHl7OruR01()}OBX|10|ST|${code}^Synthetic^LN|1|${value}||||||F\r`, options);

describe('LOINC codes keep their published meaning (spec 067-0)', () => {
  // Written out, not read from the table: a code swapped in the source must fail here.
  it('pairs each use with a confirmed code and name', () => {
    expect(Object.fromEntries(Object.entries(PGX_LOINC_CODES).map(([use, { code, publishedName }]) => [use, `${code} ${publishedName}`]))).toEqual({
      GENETIC_ANALYSIS_REPORT: '51969-4 Genetic analysis report',
      MASTER_GENETIC_PANEL: '81247-9 Master HL7 genetic variant reporting panel',
      GENOTYPE_DISPLAY: '84413-4 Genotype display name',
      GENE_STUDIED: '48018-6 Gene studied [ID]',
      METABOLIZER_PHENOTYPE: "53040-2 Genetic variation's effect on drug metabolism",
      GENOMIC_DNA_CHANGE: '81290-9 Genomic DNA change (gHGVS)',
      COPY_NUMBER: '82155-3 Genomic structural variant copy number',
      ASSAY_METHOD: '81304-8 Variant analysis method [Type]',
    });
  });

  it.each(MISUSED)('holds %s (%s) in FHIR and stores nothing from it', (code, _name, value) => {
    const before = parseFhirPgxDiagnosticReport(makeSyntheticFhirResultBundle(), options);
    const res = fhirWith(code, { valueCodeableConcept: { text: value } });
    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toEqual(['unrecognized-loinc-code']);
    expect(res.findings).toEqual(before.findings);
    expect(res.assay).toEqual(before.assay);
  });

  it.each(MISUSED)('holds %s (%s) in HL7 v2 and stores nothing from it', (code, _name, value) => {
    const before = parseHl7OruR01(makeSyntheticHl7OruR01(), options);
    const res = hl7With(code, value);
    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toEqual(['unallowlisted-obx-code']);
    expect(res.findings).toEqual(before.findings);
    expect(res.assay).toEqual(before.assay);
  });

  it('holds a whole FHIR observation coded as clinical significance', () => {
    const bundle = makeSyntheticFhirResultBundle();
    const observation = bundle.entry[3]!.resource as Record<string, unknown>;
    observation.code = loinc('53037-8');
    observation.valueCodeableConcept = { text: 'Pathogenic' };
    const res = parseFhirPgxDiagnosticReport(bundle, options);
    expect(res.status).toBe('held');
    expect(res.holdReasons.map((h) => h.code)).toContain('unrecognized-loinc-code');
    expect(JSON.stringify(res.findings)).not.toContain('Pathogenic');
  });

  // Without a diplotype to infer it from, the copy number can only come from its own code.
  it('reads a copy number sent alone under 82155-3 in both channels', () => {
    const hl7 = makeSyntheticHl7OruR01()
      .split('\r')
      .filter((segment) => !segment.startsWith('OBX|6|'))
      .join('\r');
    const bundle = makeSyntheticFhirResultBundle();
    const observation = bundle.entry[4]!.resource as { valueCodeableConcept?: unknown; component: unknown[] };
    delete observation.valueCodeableConcept;
    observation.component = [observation.component[0], { code: loinc('82155-3'), valueInteger: 3 }];
    for (const res of [parseHl7OruR01(hl7, options), parseFhirPgxDiagnosticReport(bundle, options)]) {
      expect(res.status).toBe('ready');
      expect(res.findings.find((f) => f.gene === 'CYP2D6')?.reportedCall).toEqual({ kind: 'copy-number', originalText: 'CN=3', copyNumber: 3 });
    }
  });

  it('reads the metabolizer phenotype and the method under their own codes in both channels', () => {
    const hl7 = parseHl7OruR01(makeSyntheticHl7OruR01(), options);
    expect(hl7.findings.find((f) => f.gene === 'CYP2D6')?.labPhenotype).toBe('Ultrarapid Metabolizer');
    expect(hl7.assay.method).toBe('Targeted NGS + TaqMan CNV (Synthetic)');
    const bundle = makeSyntheticFhirResultBundle();
    (bundle.entry[2]!.resource as Record<string, unknown>).code = loinc('81304-8');
    (bundle.entry[3]!.resource as { component: unknown[] }).component[1] = { code: loinc('53040-2'), valueCodeableConcept: { text: 'Poor Metabolizer' } };
    const fhir = parseFhirPgxDiagnosticReport(bundle, options);
    expect(fhir.status).toBe('ready');
    expect(fhir.findings.find((f) => f.gene === 'CYP2C19')?.labPhenotype).toBe('Poor Metabolizer');
    expect(fhir.assay.method).toBe('Targeted NGS + TaqMan CYP2D6 CNV (Synthetic)');
  });

  it('allows no code outside the table', () => {
    const codes: string[] = Object.values(PGX_LOINC_CODES).map(({ code }) => code);
    expect([...ALLOWLISTED_OBSERVATION_LOINC_CODES].filter((code) => !codes.includes(code))).toEqual([]);
  });
});
