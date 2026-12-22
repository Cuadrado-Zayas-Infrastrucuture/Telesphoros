import { z } from 'zod';
import { hasAtMostThreeDecimals, hasAtMostTwoDecimals } from './diplotype';
import {
  alleleNameSchema,
  doseIntentSchema,
  doseUnitSchema,
  drugNameSchema,
  geneSymbolSchema,
  KNOWLEDGE_ORIGINS,
  MAX_DAILY_DOSE_MG,
  therapyPhaseSchema,
  toDailyDoseMgThousandths,
  treatmentHistorySchema,
} from './knowledge';
import { callerReasonCodeSchema, cpicStrengthSchema, reasonCodeSchema, verificationStateSchema } from './vocabulary';

/**
 * What the report adapter hands the engine for one occurrence of a gene in a report. The engine never
 * sees the report itself.
 *
 *   canonical   the report states a phenotype; it must be one of the gene's canonical terms
 *   diplotype   the report states a diplotype; the engine maps it with the gene's tables
 *   null        the report says "no result" (or similar) where a value should be
 *   unresolved  the adapter could not turn what the report says into a value
 *
 * A gene that is simply not mentioned is not an input at all: it is `absent`.
 */
/**
 * Where a gene's value came from. Today there is one source: the diplotype or phenotype the lab printed on the report, read by the adapter.
 * A value from any other caller (an external genotype caller, for example) is added here on purpose, in its own change, and never for
 * CYP2D6 without a decision: the engine never infers a source, and the knowledge files never depend on it.
 */
export const CALL_SOURCES = ['lab-report'] as const;
export const callSourceSchema = z.enum(CALL_SOURCES);
export type CallSource = z.infer<typeof callSourceSchema>;

/**
 * Optional on purpose: evaluations stored before the field existed carry none, and their ledger hashes were taken without it, so a stored
 * input must keep parsing. Everything that produces inputs today (the report adapter) always sets it; absence means `lab-report`, the only
 * source there was.
 */
const source = { callSource: callSourceSchema.optional() };

export const geneInputSchema = z.discriminatedUnion('state', [
  z.strictObject({ gene: geneSymbolSchema, state: z.literal('canonical'), phenotype: z.string().max(100), ...source }),
  z.strictObject({ gene: geneSymbolSchema, state: z.literal('diplotype'), diplotype: z.string().max(100), ...source }),
  z.strictObject({
    gene: geneSymbolSchema,
    state: z.literal('carrier'),
    allele: alleleNameSchema,
    carrierState: z.enum(['positive', 'negative']),
    ...source,
  }),
  z.strictObject({
    gene: geneSymbolSchema,
    state: z.literal('activity'),
    value: z.number().min(0).max(1_000_000).refine(hasAtMostTwoDecimals, 'At most two decimal places.'),
    unit: z.string().min(1).max(40),
    ...source,
  }),
  z.strictObject({ gene: geneSymbolSchema, state: z.literal('null'), ...source }),
  z.strictObject({ gene: geneSymbolSchema, state: z.literal('unresolved'), reasonCode: callerReasonCodeSchema, ...source }),
]);
export type GeneInput = z.infer<typeof geneInputSchema>;

export const MAX_GENE_INPUTS = 200;
export const geneInputsSchema = z.array(geneInputSchema).max(MAX_GENE_INPUTS);

/** Schema 1.5 total daily dose input (mg/day or g/day, canonicalized <= 100,000 mg/day). */
export const evaluationDailyDoseSchema = z
  .strictObject({
    value: z.number().gt(0).max(MAX_DAILY_DOSE_MG).refine(hasAtMostThreeDecimals, 'At most three decimal places.'),
    unit: doseUnitSchema,
  })
  .superRefine((dose, ctx) => {
    if (toDailyDoseMgThousandths(dose.value, dose.unit) > MAX_DAILY_DOSE_MG * 1000) {
      ctx.addIssue({ code: 'custom', message: 'Daily dose must be at most 100,000 mg/day (100 g/day).', path: ['value'] });
    }
  });
export type EvaluationDailyDose = z.infer<typeof evaluationDailyDoseSchema>;

/** Optional clinical context predicates for evaluating context-scoped schema 1.4/1.5 guidelines. */
export const evaluationContextSchema = z.strictObject({
  indicationCode: z
    .string()
    .regex(/^[A-Za-z0-9.-]{1,32}$/, 'An indication code such as SNOMED or ICD-10.')
    .optional(),
  population: z.enum(['adult', 'pediatric']).optional(),
  route: z.string().min(1).max(40).optional(),
  /** Schema 1.5: patient age in years (strictly positive, <= 150, at most 3 decimals). */
  ageYears: z.number().gt(0).max(150).refine(hasAtMostThreeDecimals, 'At most three decimal places.').optional(),
  /** Schema 1.5: patient body weight in kilograms (strictly positive, <= 500 kg, at most 3 decimals). */
  weightKg: z.number().gt(0).max(500).refine(hasAtMostThreeDecimals, 'At most three decimal places.').optional(),
  /** Schema 1.5: initial-dose intent (high-initial-dose vs low-initial-dose). */
  doseIntent: doseIntentSchema.optional(),
  /** Schema 1.5: total daily dose with validated unit (mg/day or g/day). */
  dailyDose: evaluationDailyDoseSchema.optional(),
  /** Schema 1.5: prior drug exposure / tolerance history. */
  treatmentHistory: treatmentHistorySchema.optional(),
  /** Schema 1.5: therapy phase (loading vs maintenance). */
  therapyPhase: therapyPhaseSchema.optional(),
  /** Schema 1.5: whether clinically suitable alternative therapies are available. */
  alternativesAvailable: z.boolean().optional(),
});
export type EvaluationContext = z.infer<typeof evaluationContextSchema>;

export const evaluationOptionsSchema = z.strictObject({
  /** Drugs to evaluate. Omit to evaluate every drug the loaded guidelines cover; an empty list evaluates none. */
  drugs: z.array(drugNameSchema).max(500).optional(),
  /** Optional patient/prescription context used to select context-scoped schema 1.4 guidelines. */
  context: evaluationContextSchema.optional(),
});
export type EvaluationOptions = z.infer<typeof evaluationOptionsSchema>;

/** The resolved state of one gene, after duplicates, sentinels and diplotypes have been dealt with. */
export const geneStateResultSchema = z.discriminatedUnion('state', [
  z.strictObject({
    gene: geneSymbolSchema,
    state: z.literal('canonical'),
    phenotype: z.string(),
    /** Present only when the phenotype came from a diplotype: its one canonical spelling. */
    diplotype: z.string().nullable(),
    /** Present only for genes mapped by activity score. */
    activityScore: z.number().nullable(),
    reasonCode: z.null(),
  }),
  z.strictObject({
    gene: geneSymbolSchema,
    state: z.enum(['absent', 'null', 'unresolved']),
    phenotype: z.null(),
    diplotype: z.null(),
    activityScore: z.null(),
    reasonCode: reasonCodeSchema,
  }),
]);
export type GeneStateResult = z.infer<typeof geneStateResultSchema>;

/** The genes behind one result, kept brief. */
const geneEvidenceSchema = z.strictObject({
  gene: geneSymbolSchema,
  state: z.enum(['canonical', 'absent', 'null', 'unresolved']),
  phenotype: z.string().nullable(),
  reasonCode: reasonCodeSchema.nullable(),
});
export type GeneEvidence = z.infer<typeof geneEvidenceSchema>;

/** Where the answer comes from, in enough detail for a person to check it against the published source. */
export const citationSchema = z.strictObject({
  guidelineId: z.string(),
  guidelineVersion: z.string(),
  sourceUrl: z.string(),
  locator: z.strictObject({ table: z.string(), row: z.string(), column: z.string().nullable() }),
  verification: verificationStateSchema,
  /** The signers whose signatures over the cited file the production load verified (audit CLIN-01). Absent for unsigned or non-production knowledge. */
  signedBy: z.array(z.string()).min(2).max(4).optional(),
});
export type Citation = z.infer<typeof citationSchema>;

/**
 * Standard identifiers of the cell a result came from (spec 033 K2-6), copied from schema 1.3 knowledge. Absent when the
 * guideline or any of its gene maps is schema 1.2. They never change an outcome; they are the join key for records.
 */
export const resultIdentifiersSchema = z.strictObject({
  rxcui: z.string(),
  genes: z.array(z.strictObject({ gene: geneSymbolSchema, hgncId: z.string(), pharmvarVersion: z.string().nullable() })),
  origin: z.enum(KNOWLEDGE_ORIGINS),
});
export type ResultIdentifiers = z.infer<typeof resultIdentifiersSchema>;

const base = {
  drug: drugNameSchema,
  genes: z.array(geneSymbolSchema),
  geneStates: z.array(geneEvidenceSchema),
};

/**
 * One result per drug and guideline. The guideline's wording and strength appear ONLY in `shown`
 * and in `no-published-recommendation` (when the guideline itself says "No recommendation"): a cell
 * that is unverified or disputed never exposes its wording.
 */
export const drugResultSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('shown'),
    ...base,
    strength: cpicStrengthSchema,
    citation: citationSchema,
    /** The guideline's wording, verbatim. */
    recommendationText: z.string(),
    implication: z.string().nullable(),
    identifiers: resultIdentifiersSchema.optional(),
  }),
  z.strictObject({
    outcome: z.literal('no-published-recommendation'),
    ...base,
    reasonCode: z.literal('no-published-recommendation'),
    /** Present when a verified cell says "No recommendation"; absent when the guideline has no cell for this case. */
    citation: citationSchema.nullable(),
    strength: cpicStrengthSchema.nullable(),
    recommendationText: z.string().nullable(),
    implication: z.string().nullable(),
    /** Only with a citation: identifiers name a cell. */
    identifiers: resultIdentifiersSchema.optional(),
  }),
  z.strictObject({
    outcome: z.literal('held'),
    ...base,
    reasonCode: reasonCodeSchema,
    /** Present for out-of-review-scope and cell-disputed, so a reviewer can find the cell. No wording. */
    citation: citationSchema.nullable(),
    /** Only with a citation: identifiers name a cell. */
    identifiers: resultIdentifiersSchema.optional(),
  }),
  z.strictObject({
    outcome: z.literal('abstained'),
    ...base,
    reasonCode: z.literal('association-abstained'),
  }),
  z.strictObject({
    outcome: z.literal('no-guideline'),
    drug: drugNameSchema,
    genes: z.tuple([]),
    geneStates: z.tuple([]),
    reasonCode: z.literal('no-guideline-for-drug'),
  }),
]);
export type DrugResult = z.infer<typeof drugResultSchema>;

export const evaluationResultSchema = z.strictObject({
  /** Identifies exactly which knowledge files produced this result. */
  knowledgeSetId: z.string().regex(/^[0-9a-f]{64}$/),
  geneStates: z.array(geneStateResultSchema),
  results: z.array(drugResultSchema),
});
export type EvaluationResult = z.infer<typeof evaluationResultSchema>;
