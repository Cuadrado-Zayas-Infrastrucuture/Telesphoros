import { z } from 'zod';

const count = z.number().int().nonnegative();
const timestamp = z.string().min(1);

/**
 * One operations bucket (workflow item #12): how many, and when the oldest one arrived. Counts and ages only — never a clinical
 * value, a patient label, or a record's contents (spec 12 §1, D-1).
 */
export const operationsBucketSchema = z.strictObject({
  count,
  /** When the oldest item in the bucket arrived; null when the bucket is empty. */
  oldestAt: timestamp.nullable(),
});
export type OperationsBucket = z.infer<typeof operationsBucketSchema>;

/**
 * `GET /operations/review-queue` (admin only): the review queues as counts. `off` is the synthetic-assessment switch off in this
 * environment, a state and not a failure — the same state the review surface itself shows. Findings and receipts awaiting
 * structured entry are counted apart, because a receipt is the wait before findings exist, not a finding in review; together
 * they are the findings queue's total. `quarantine` is null when the ledger store is not available in this environment.
 */
export const operationsReviewQueueDtoSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('off') }),
  z.strictObject({
    state: z.literal('ready'),
    patientLinks: operationsBucketSchema,
    findings: operationsBucketSchema,
    receiptsAwaitingEntry: operationsBucketSchema,
    quarantine: operationsBucketSchema.nullable(),
  }),
]);
export type OperationsReviewQueueDto = z.infer<typeof operationsReviewQueueDtoSchema>;

/**
 * `GET /operations/dispositions` (admin only): current evaluations by work state. `held` counts evaluations held as a whole;
 * held, abstained and no-guideline results are per-result outcomes, counted over the results of current evaluations.
 * `heldResults` is always sent; it is optional because the frontend is published separately and can run ahead of the API. `staleKnowledge`
 * counts current evaluations made under an earlier knowledge set than the one now loaded. `off` when neither the pipeline
 * nor the synthetic assessment is on, or the ledger store is not available.
 */
export const operationsDispositionsDtoSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('off') }),
  z.strictObject({
    state: z.literal('ready'),
    held: operationsBucketSchema,
    heldResults: operationsBucketSchema.optional(),
    abstainedResults: operationsBucketSchema,
    noGuidelineResults: operationsBucketSchema,
    staleKnowledge: operationsBucketSchema,
  }),
]);
export type OperationsDispositionsDto = z.infer<typeof operationsDispositionsDtoSchema>;

/**
 * `GET /operations/knowledge` (admin only): the live knowledge set as the server sees it — id, mode, projected-at and counts
 * only (D-2). Signer names and the signed date are not exposed by the public API and are not shown.
 */
export const operationsKnowledgeDtoSchema = z.strictObject({
  knowledgeSet: z
    .strictObject({
      id: z.string().min(1),
      mode: z.enum(['production', 'non-production']),
      containsSynthetic: z.boolean(),
      projectedAt: timestamp.nullable(),
    })
    .nullable(),
  counts: z.strictObject({
    allowlistedGenes: count,
    loadedGenes: count,
    therapeuticClasses: count,
    guidelines: count,
    verifiedCells: count,
    heldCells: count,
    modifiers: count,
  }),
});
export type OperationsKnowledgeDto = z.infer<typeof operationsKnowledgeDtoSchema>;

/**
 * `GET /operations/ledger` (admin only): the last verification the record log earned, read from its latest checkpoint —
 * never a fresh verification (that stays the pipeline-gated `GET /ledger/verify`, D-3). `not-available` when this
 * environment has no ledger store to read. A null `lastVerifiedAt` means no checkpoint exists yet: never verified.
 */
export const operationsLedgerDtoSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('not-available') }),
  z.strictObject({
    state: z.literal('ready'),
    readiness: z.enum(['up', 'verifying', 'contained', 'down']),
    /** This organization's record log is stopped by an open incident (or a global hold). */
    contained: z.boolean(),
    lastVerifiedAt: timestamp.nullable(),
    mode: z.enum(['full', 'tail']).nullable(),
    /** The chain sequence the checkpoint verified up to, as text (a bigint on the wire). */
    headSeq: z.string().regex(/^\d+$/).nullable(),
  }),
]);
export type OperationsLedgerDto = z.infer<typeof operationsLedgerDtoSchema>;

/** One recorded medication-list review run (issue #246): who recorded it, when, and which list it covered. No clinical content. */
export const medicationListReviewRunSchema = z.strictObject({
  recordedAt: timestamp,
  /** The recording member's identifier, never a name (D-1). */
  recordedBy: z.string().min(1),
  listVersion: z.string().min(1),
  ingredientCount: count,
});
export type MedicationListReviewRun = z.infer<typeof medicationListReviewRunSchema>;

/**
 * `GET /operations/medication-list-review` (admin only) and the answer to recording a run. `nextDueAt` is fixed arithmetic
 * from the cadence (second Tuesday of the month, 09:00 America/Puerto_Rico), not a stored value. `overdue` says the most
 * recent due time has passed with no run recorded since it.
 */
export const operationsMedicationListReviewDtoSchema = z.strictObject({
  lastRun: medicationListReviewRunSchema.nullable(),
  /** The list a run recorded now would cover; null when no verified list is installed. */
  currentList: z.strictObject({ version: z.string().min(1), ingredientCount: count }).nullable(),
  nextDueAt: timestamp,
  overdue: z.boolean(),
});
export type OperationsMedicationListReviewDto = z.infer<typeof operationsMedicationListReviewDtoSchema>;

/** `POST /operations/medication-list-review`: the server fills in the list version and ingredient count; the body is empty. */
export const medicationListReviewRecordSchema = z.strictObject({});
export type MedicationListReviewRecord = z.infer<typeof medicationListReviewRecordSchema>;
