import { z } from 'zod';
import { CLINICAL_USE } from './lab-report';

/**
 * Spec 044 slice A: one patient's genomic profile, their current medications checked against stored results, and optionally one drug
 * checked before it is prescribed. Read only; built from stored evaluations, never by running the engine (D6). SYNTHETIC, NON-PRODUCTION.
 */

const rxcuiParamSchema = z
  .string()
  .regex(/^[1-9][0-9]*$/, 'Choose a coded drug.')
  .max(16);

function rxcuiListParam(max: number) {
  return z
    .string()
    .min(1)
    .max(max * 17)
    .transform((raw) => raw.split(','))
    .pipe(
      z
        .array(rxcuiParamSchema)
        .min(1)
        .max(max)
        .refine((items) => new Set(items).size === items.length, 'Each drug may appear only once.'),
    )
    .optional();
}

/**
 * `?rxcui=`: the same form a recorded medication's RxCUI takes (`patient-medications.ts`), so a synthetic `syn-rxcui-` id cannot be asked for.
 * Spec 064 adds optional bounded `addRxcui` (1..5) and `stopRxcui` (1..10) comma-separated RxCUI lists for read-only what-if simulation.
 */
export const genomicProfileQuerySchema = z.strictObject({
  rxcui: rxcuiParamSchema.optional(),
  addRxcui: rxcuiListParam(5),
  stopRxcui: rxcuiListParam(10),
});
export type GenomicProfileQuery = z.infer<typeof genomicProfileQuerySchema>;

/** The four words a check can carry (D4). "Guidelines changed" is the separate `knowledgeChanged` flag, shown beside any of them. */
export const GENOMIC_CHECK_WORDS = ['review', 'held', 'no-recommendation', 'no-guideline-loaded'] as const;
export const genomicCheckWordSchema = z.enum(GENOMIC_CHECK_WORDS);
export type GenomicCheckWord = z.infer<typeof genomicCheckWordSchema>;

export const genomicGeneSourceSchema = z.strictObject({
  evaluationId: z.uuid(),
  reportId: z.uuid(),
  /** The evaluation's `createdAt`, in the same form the evaluation DTO gives it (a non-empty string, not re-parsed). */
  evaluatedAt: z.string().min(1),
  state: z.string(),
  phenotype: z.string().nullable(),
  diplotype: z.string().nullable(),
  activityScore: z.string().nullable(),
  reasonCode: z.string().nullable(),
});
export type GenomicGeneSource = z.infer<typeof genomicGeneSourceSchema>;

/** Spec 045: where a signed gene modifier list says it (PN-7). */
const modifierSourceSchema = z.strictObject({
  listId: z.string(),
  source: z.string(),
  sourceVersion: z.string(),
  sourceUrl: z.string(),
  table: z.string(),
  row: z.string().nullable(),
});

/**
 * Spec 045 N2: a current, active medication of this patient that a signed gene modifier list names as an inhibitor or inducer of the protein a
 * gene encodes (phenoconversion, step 1: a notice only). Facts, never sentences: the wording is the founders' (P-D6). The genotype, the word and
 * every result stay exactly as they are without it (PN-4).
 */
export const contextNoticeSchema = z.strictObject({
  kind: z.literal('gene-modifier'),
  gene: z.string(),
  medication: z.strictObject({
    rxcui: z.string(),
    name: z.string(),
    /** False when the medication has no recorded start month: the screen then says so (D4). */
    startRecorded: z.boolean(),
  }),
  effect: z.enum(['inhibitor', 'inducer']),
  strength: z.enum(['strong', 'moderate']),
  /** Where the list says it (PN-7). */
  source: modifierSourceSchema,
});
export type ContextNotice = z.infer<typeof contextNoticeSchema>;

/**
 * Spec 045 N4: the drug checked before prescribing is listed as an inhibitor or inducer of a gene that guidance for this patient rests on:
 * current medications whose matching results used the gene, and the checked drug itself (`self`) when its own results did. Only on the
 * `?rxcui=` check, only when something is affected (N4-D1), and never for a drug the patient already takes (N2 covers it). Facts only.
 */
export const candidateNoticeSchema = z.strictObject({
  kind: z.literal('candidate-modifier'),
  gene: z.string(),
  effect: z.enum(['inhibitor', 'inducer']),
  strength: z.enum(['strong', 'moderate']),
  /** In medication name order, the checked drug last; its own name is the caller's (null), as for the check itself. */
  affected: z.array(z.strictObject({ rxcui: z.string(), name: z.string().nullable(), self: z.boolean() })).min(1),
  source: modifierSourceSchema,
});
export type CandidateNotice = z.infer<typeof candidateNoticeSchema>;

export const genomicGeneSchema = z.strictObject({
  gene: z.string(),
  /** `resolved`: every source agrees; `conflict`: two sources differ and both are listed; `not-resolved`: named, but no source resolved it. */
  status: z.enum(['resolved', 'conflict', 'not-resolved']),
  sources: z.array(genomicGeneSourceSchema).min(1),
  /** Spec 045 N2: current medications listed against this gene. Absent while no gene modifier list is loaded. */
  contextNotices: z.array(contextNoticeSchema).optional(),
});
export type GenomicGene = z.infer<typeof genomicGeneSchema>;

export const genomicCheckResultSchema = z.strictObject({
  evaluationId: z.uuid(),
  resultId: z.uuid(),
  outcome: z.string(),
  reasonCode: z.string().nullable(),
  strength: z.string().nullable(),
  recommendationText: z.string().nullable(),
  implication: z.string().nullable(),
  citation: z.looseObject({}).nullable(),
  genes: z.array(z.string()),
  /**
   * Spec 044 slice B part 2 (B2-D5): the scope its evaluation was stored with, so the screen can show K2c's signed-knowledge label. Copied
   * unchanged; optional so a response from before it parses.
   */
  scope: z.string().nullable().optional(),
});
export type GenomicCheckResult = z.infer<typeof genomicCheckResultSchema>;

export const genomicCheckSchema = z.strictObject({
  rxcui: z.string(),
  /** The recorded medication's name; null for a `?rxcui=` check, whose name the caller already has. */
  name: z.string().nullable(),
  /** True when the checked drug is a combination product, checked only as the combination (spec 039 D2). Absent when the builder did not resolve it. */
  combination: z.boolean().optional(),
  word: genomicCheckWordSchema,
  /** True when a result relied on guidelines that are no longer the loaded ones, or, for `no-guideline-loaded`, when any evaluation did. */
  knowledgeChanged: z.boolean(),
  /** True when a gene a matching result used is in conflict between sources. */
  conflict: z.boolean(),
  /** Every matching result, so a held result beside a shown one is visible (P1). Empty for `no-guideline-loaded`. */
  results: z.array(genomicCheckResultSchema),
  /** Spec 045 N2: current medications listed against a gene these results used. Absent while no gene modifier list is loaded. */
  contextNotices: z.array(contextNoticeSchema).optional(),
  /** Spec 045 N4: on the `?rxcui=` check only, the checked drug as a modifier of genes this patient's guidance rests on. */
  candidateNotices: z.array(candidateNoticeSchema).optional(),
});
export type GenomicCheck = z.infer<typeof genomicCheckSchema>;

export const genomicClassPeerSchema = z.strictObject({
  rxcui: z.string(),
  name: z.string(),
  displayName: z.string(),
  isActiveMedication: z.boolean(),
  /** True when at least one confirmed usable evaluation holds a stored result matching this peer's RxCUI; false when not evaluated. */
  evaluatedInStoredReports: z.boolean(),
  check: genomicCheckSchema.nullable(),
  genes: z.array(z.string()),
  candidateNotices: z.array(candidateNoticeSchema).optional(),
});
export type GenomicClassPeer = z.infer<typeof genomicClassPeerSchema>;

export const genomicClassComparisonSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  atcPrefix: z.string().optional(),
  sourceCitation: z.string(),
  activeMedicationRxcuis: z.array(z.string()),
  peers: z.array(genomicClassPeerSchema).min(1),
});
export type GenomicClassComparison = z.infer<typeof genomicClassComparisonSchema>;

export const genomicGeneSimulationDiffSchema = z.strictObject({
  gene: z.string(),
  addedNotices: z.array(contextNoticeSchema),
  removedNotices: z.array(contextNoticeSchema),
  remainingNotices: z.array(contextNoticeSchema),
});
export type GenomicGeneSimulationDiff = z.infer<typeof genomicGeneSimulationDiffSchema>;

export const genomicMedicationSimulationDiffSchema = z.strictObject({
  rxcui: z.string(),
  name: z.string().nullable(),
  scenarioState: z.enum(['active', 'simulated-add', 'simulated-stop']),
  word: genomicCheckWordSchema,
  addedNotices: z.array(contextNoticeSchema),
  removedNotices: z.array(contextNoticeSchema),
  remainingNotices: z.array(contextNoticeSchema),
});
export type GenomicMedicationSimulationDiff = z.infer<typeof genomicMedicationSimulationDiffSchema>;

/**
 * Spec 064: read-only, ephemeral phenoconversion what-if diff projection. Never shifts genotypes/phenotypes, never runs the engine,
 * and never alters baseline `genes`, `medications`, or `classComparisons`.
 */
export const genomicSimulationSchema = z.strictObject({
  addedRxcuis: z.array(z.string()),
  stoppedRxcuis: z.array(z.string()),
  geneDiffs: z.array(genomicGeneSimulationDiffSchema),
  medicationDiffs: z.array(genomicMedicationSimulationDiffSchema),
});
export type GenomicSimulation = z.infer<typeof genomicSimulationSchema>;

export const genomicProfileDtoSchema = z.strictObject({
  patientId: z.uuid(),
  clinicalUse: z.literal(CLINICAL_USE),
  /** True when the patient has more current evaluations than were read; the profile then says so instead of claiming to be complete. */
  capped: z.boolean(),
  genes: z.array(genomicGeneSchema),
  /** Current evaluations whose patient link a second person has not verified: listed, never used (D2). */
  awaitingLinkReview: z.array(z.strictObject({ evaluationId: z.uuid(), reportId: z.uuid() })),
  /** One per current, active medication. */
  medications: z.array(genomicCheckSchema),
  /** The `?rxcui=` check, or null without one. */
  check: genomicCheckSchema.nullable(),
  /** Spec 045 N2 (D8, PN-6): whether any gene modifier list is loaded, so the screen can say that interactions are not checked yet. */
  modifierLists: z.strictObject({ loaded: z.boolean() }).optional(),
  /** Spec 056 Slice 1: read-only peer comparisons grouped by therapeutic class, built solely from stored usable evaluations. */
  classComparisons: z.array(genomicClassComparisonSchema).optional(),
  /** Spec 064 Slice 1: read-only hypothetical modifier notice diff when `addRxcui` or `stopRxcui` is supplied. */
  simulation: genomicSimulationSchema.optional(),
});
export type GenomicProfileDto = z.infer<typeof genomicProfileDtoSchema>;
