/**
 * Standard clinical terminologies and strict allowlists for deterministic PGx
 * FHIR R4 Genomics Reporting (3.0.0) and HL7 v2 OML^O21 / ORU^R01 exchange.
 *
 * Per ADR 0002, unknown genes, unallowlisted LOINC codes, or malformed calls
 * must end in an explicit hold rather than a guess.
 */

export const FHIR_GENOMICS_IG_VERSION = '3.0.0' as const;
export const FHIR_GENOMICS_PROFILE_BASE = 'http://hl7.org/fhir/uv/genomics-reporting/StructureDefinition/' as const;
export const FHIR_GENOMIC_REPORT_PROFILE = `${FHIR_GENOMICS_PROFILE_BASE}genomic-report|${FHIR_GENOMICS_IG_VERSION}` as const;
export const FHIR_GENOTYPE_PROFILE = `${FHIR_GENOMICS_PROFILE_BASE}genotype|${FHIR_GENOMICS_IG_VERSION}` as const;
export const FHIR_THERAPEUTIC_IMPLICATION_PROFILE = `${FHIR_GENOMICS_PROFILE_BASE}therapeutic-implication|${FHIR_GENOMICS_IG_VERSION}` as const;

export const LOINC_SYSTEM = 'http://loinc.org' as const;
export const HGNC_SYSTEM = 'http://www.genenames.org' as const;
export const SNOMED_SYSTEM = 'http://snomed.info/sct' as const;
export const V2_DIAGNOSTIC_SERVICE_SYSTEM = 'http://terminology.hl7.org/CodeSystem/v2-0074' as const;
export const OBSERVATION_CATEGORY_SYSTEM = 'http://terminology.hl7.org/CodeSystem/observation-category' as const;
export const TELESPHOROS_NAMESPACE = 'https://telesphoros.app' as const;

/**
 * Each code with the name LOINC publishes for it, so a code used for something else is visible in review. Names confirmed in the US National
 * Library of Medicine's LOINC service (Clinical Table Search Service) on the date given. Confirm a new code there or on loinc.org first.
 */
export const PGX_LOINC_CODES = {
  GENETIC_ANALYSIS_REPORT: { code: '51969-4', publishedName: 'Genetic analysis report', confirmedOn: '2026-12-18' },
  MASTER_GENETIC_PANEL: { code: '81247-9', publishedName: 'Master HL7 genetic variant reporting panel', confirmedOn: '2026-12-18' },
  /** Star-allele diplotypes too: LOINC has no code of its own for them, and the Genomics Reporting IG uses this one for a genotype. */
  GENOTYPE_DISPLAY: { code: '84413-4', publishedName: 'Genotype display name', confirmedOn: '2026-12-18' },
  GENE_STUDIED: { code: '48018-6', publishedName: 'Gene studied [ID]', confirmedOn: '2026-12-18' },
  /** Its answers are the five metabolizer phenotypes. It does not fit a transporter such as SLCO1B1. */
  METABOLIZER_PHENOTYPE: { code: '53040-2', publishedName: "Genetic variation's effect on drug metabolism", confirmedOn: '2026-12-18' },
  GENOMIC_DNA_CHANGE: { code: '81290-9', publishedName: 'Genomic DNA change (gHGVS)', confirmedOn: '2026-12-18' },
  COPY_NUMBER: { code: '82155-3', publishedName: 'Genomic structural variant copy number', confirmedOn: '2026-12-18' },
  ASSAY_METHOD: { code: '81304-8', publishedName: 'Variant analysis method [Type]', confirmedOn: '2026-12-18' },
} as const;

export type PgxLoincCode = (typeof PGX_LOINC_CODES)[keyof typeof PGX_LOINC_CODES]['code'];

export const ALLOWLISTED_OBSERVATION_LOINC_CODES: ReadonlySet<string> = new Set<string>([
  PGX_LOINC_CODES.MASTER_GENETIC_PANEL.code,
  PGX_LOINC_CODES.GENOTYPE_DISPLAY.code,
  PGX_LOINC_CODES.GENE_STUDIED.code,
  PGX_LOINC_CODES.METABOLIZER_PHENOTYPE.code,
  PGX_LOINC_CODES.GENOMIC_DNA_CHANGE.code,
  PGX_LOINC_CODES.COPY_NUMBER.code,
  PGX_LOINC_CODES.ASSAY_METHOD.code,
]);

export interface AllowlistedGene {
  readonly symbol: string;
  readonly hgncId: string;
}

/**
 * Tier-1 CPIC/FDA pharmacogenes with canonical HGNC identifiers.
 */
export const ALLOWLISTED_PGX_GENES: readonly AllowlistedGene[] = [
  { symbol: 'CYP2C19', hgncId: 'HGNC:2621' },
  { symbol: 'CYP2D6', hgncId: 'HGNC:2625' },
  { symbol: 'CYP2C9', hgncId: 'HGNC:2623' },
  { symbol: 'CYP3A5', hgncId: 'HGNC:2638' },
  { symbol: 'CYP4F2', hgncId: 'HGNC:2645' },
  { symbol: 'SLCO1B1', hgncId: 'HGNC:10959' },
  { symbol: 'VKORC1', hgncId: 'HGNC:23663' },
  { symbol: 'TPMT', hgncId: 'HGNC:12014' },
  { symbol: 'NUDT15', hgncId: 'HGNC:23063' },
  { symbol: 'DPYD', hgncId: 'HGNC:3012' },
  { symbol: 'UGT1A1', hgncId: 'HGNC:12530' },
  { symbol: 'HLA-A', hgncId: 'HGNC:4931' },
  { symbol: 'HLA-B', hgncId: 'HGNC:4932' },
  { symbol: 'G6PD', hgncId: 'HGNC:4057' },
  { symbol: 'IFNL3', hgncId: 'HGNC:18365' },
  { symbol: 'MT-RNR1', hgncId: 'HGNC:7470' },
  { symbol: 'RYR1', hgncId: 'HGNC:10483' },
  { symbol: 'CACNA1S', hgncId: 'HGNC:1397' },
] as const;

const GENE_BY_SYMBOL = new Map<string, AllowlistedGene>(ALLOWLISTED_PGX_GENES.map((g) => [g.symbol.toUpperCase(), g]));
const GENE_BY_HGNC = new Map<string, AllowlistedGene>(ALLOWLISTED_PGX_GENES.map((g) => [g.hgncId.toUpperCase(), g]));

export function resolveAllowlistedGene(symbolOrHgnc: string | null | undefined): AllowlistedGene | null {
  if (!symbolOrHgnc) return null;
  const trimmed = symbolOrHgnc.trim().toUpperCase();
  if (!trimmed) return null;
  return GENE_BY_SYMBOL.get(trimmed) ?? GENE_BY_HGNC.get(trimmed) ?? null;
}

export const SPECIMEN_SNOMED_CODES = {
  'buccal-swab': { code: '258564008', display: 'Buccal smear sample' },
  'whole-blood': { code: '119297000', display: 'Blood specimen' },
  saliva: { code: '119342007', display: 'Saliva specimen' },
  dna: { code: '258566005', display: 'Deoxyribonucleic acid sample' },
} as const;

export type SpecimenTypeKey = keyof typeof SPECIMEN_SNOMED_CODES;

export const HOLD_REASON_CODES = [
  'malformed-payload',
  'payload-too-large',
  'missing-provenance',
  'unsupported-report-status',
  'unrecognized-loinc-code',
  'unrecognized-gene',
  'missing-gene-identifier',
  'conflicting-target-calls',
  'missing-assay-limitations',
  'ambiguous-or-unresolved-call',
  'unsupported-hl7-message-type',
  'missing-required-segment',
  'unallowlisted-obx-code',
  'invalid-diplotype-format',
  'no-pgx-findings',
  'assay-manifest-mismatch',
  'assay-manifest-tampered',
  'assay-tier1-locus-dropout',
  'assay-structural-hybrid-unresolvable',
] as const;

export type HoldReasonCode = (typeof HOLD_REASON_CODES)[number];
