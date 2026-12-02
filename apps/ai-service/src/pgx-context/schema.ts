import { z } from 'zod';

export const AI_PGX_CONTEXT_VERSION = 'ai-pgx-context-1.0' as const;

export const AI_PGX_JSONLD_CONTEXT = {
  hgnc: 'https://www.genenames.org/data/gene-symbol-report/#!/hgnc_id/',
  rxcui: 'http://purl.bioontology.org/ontology/RXNORM/',
  loinc: 'https://loinc.org/',
  pharmvar: 'https://www.pharmvar.org/gene/',
  cpic: 'https://cpicpgx.org/guidelines/',
  snomed: 'http://snomed.info/id/',
} as const;

const nonBlank = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim().length > 0, 'Value cannot be blank.');

const geneSymbol = z.string().regex(/^[A-Z][A-Za-z0-9-]{1,19}$/);
const hgncId = z.string().regex(/^HGNC:\d{1,7}$/);
const rxcui = z.string().regex(/^rxcui:\d{1,10}$/);
const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

export const activeMedicationContextSchema = z.strictObject({
  drug: nonBlank(80),
  rxcui,
  modifierRoles: z.array(nonBlank(80)).max(8),
});
export type ActiveMedicationContext = z.infer<typeof activeMedicationContextSchema>;

export const phenoconversionNoticeContextSchema = z.strictObject({
  modifierDrug: nonBlank(80),
  modifierRxcui: rxcui,
  effect: z.enum(['strong-inhibitor', 'moderate-inhibitor', 'weak-inhibitor', 'strong-inducer', 'moderate-inducer']),
  adjustedPhenotype: nonBlank(80),
  citationLocator: nonBlank(160),
});
export type PhenoconversionNoticeContext = z.infer<typeof phenoconversionNoticeContextSchema>;

export const geneFindingContextSchema = z.strictObject({
  gene: geneSymbol,
  hgncId,
  reportedDiplotype: nonBlank(80),
  copyNumber: z.number().int().min(0).max(20).nullable(),
  activityScore: z.number().min(0).max(20).nullable(),
  genotypePhenotype: nonBlank(80),
  effectivePhenotype: nonBlank(80),
  phenoconversionNotices: z.array(phenoconversionNoticeContextSchema).max(8),
  assayMethod: nonBlank(160),
  assayLimitations: z.array(nonBlank(300)).min(1).max(20),
  sourceRef: nonBlank(160),
});
export type GeneFindingContext = z.infer<typeof geneFindingContextSchema>;

export const drugAssessmentContextSchema = z.strictObject({
  drug: nonBlank(80),
  rxcui,
  outcome: z.enum(['shown', 'held', 'no-recommendation']),
  cpicLevel: z.enum(['A', 'A/B', 'B', 'C', 'D']),
  strength: z.enum(['Strong', 'Moderate', 'Optional', 'No recommendation']),
  verbatimRecommendation: nonBlank(2000),
  citationLocator: nonBlank(160),
});
export type DrugAssessmentContext = z.infer<typeof drugAssessmentContextSchema>;

export const aiPgxContextInputSchema = z.strictObject({
  ageBand: z.enum(['pediatric', 'adolescent', 'adult', 'older-adult', 'unknown']),
  activeMedications: z.array(activeMedicationContextSchema).max(50),
  geneFindings: z.array(geneFindingContextSchema).min(1).max(30),
  deterministicDrugAssessments: z.array(drugAssessmentContextSchema).max(50),
  knowledgeSetId: nonBlank(120),
  generatedAt: z.iso.datetime({ offset: true }),
  synthetic: z.boolean(),
});
export type AiPgxContextInput = z.infer<typeof aiPgxContextInputSchema>;

export const aiPgxContextSchema = z.strictObject({
  '@context': z.strictObject({
    hgnc: z.literal(AI_PGX_JSONLD_CONTEXT.hgnc),
    rxcui: z.literal(AI_PGX_JSONLD_CONTEXT.rxcui),
    loinc: z.literal(AI_PGX_JSONLD_CONTEXT.loinc),
    pharmvar: z.literal(AI_PGX_JSONLD_CONTEXT.pharmvar),
    cpic: z.literal(AI_PGX_JSONLD_CONTEXT.cpic),
    snomed: z.literal(AI_PGX_JSONLD_CONTEXT.snomed),
  }),
  schemaVersion: z.literal(AI_PGX_CONTEXT_VERSION),
  /** Per R1, even stripped of direct identifiers, a patient's medication list and PGx results remain PHI. */
  dataClass: z.literal('phi'),
  synthetic: z.boolean(),
  clinicalUse: z.literal('not-approved'),
  actionable: z.literal(false),
  contextDigest: sha256Hex,
  knowledgeSetId: nonBlank(120),
  generatedAt: z.iso.datetime({ offset: true }),
  patientContext: z.strictObject({
    ageBand: z.enum(['pediatric', 'adolescent', 'adult', 'older-adult', 'unknown']),
    activeMedications: z.array(activeMedicationContextSchema).max(50),
  }),
  geneFindings: z.array(geneFindingContextSchema).min(1).max(30),
  deterministicDrugAssessments: z.array(drugAssessmentContextSchema).max(50),
});
export type AiPgxContext = z.infer<typeof aiPgxContextSchema>;

export const PGX_CONTEXT_SENSORS = ['P1', 'P2', 'P3', 'P4', 'P5'] as const;
export type PgxContextSensorId = (typeof PGX_CONTEXT_SENSORS)[number];

export interface PgxContextHold {
  sensor: PgxContextSensorId;
  code: string;
  message: string;
}

export const zoneKGroundingChunkSchema = z.strictObject({
  chunkId: nonBlank(120),
  sourceKind: z.enum(['cpic-guideline', 'fda-modifier-table', 'assay-manifest']),
  gene: geneSymbol.optional(),
  drug: nonBlank(80).optional(),
  rxcui: rxcui.optional(),
  title: nonBlank(160),
  text: nonBlank(2000),
  citationLocator: nonBlank(160),
  knowledgeSetId: nonBlank(120),
});
export type ZoneKGroundingChunk = z.infer<typeof zoneKGroundingChunkSchema>;
