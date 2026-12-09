import { z } from 'zod';
import { paginatedSchema } from './pagination';

/**
 * The production review surface's queues (workflow item #4, spec 04): what is waiting for a reviewer, oldest first. Rows carry counts,
 * states and the product's own fixed words only — never a clinical value, never report text, never an actor id.
 */

/** One report whose link to its patient is undecided for the file it holds now: no decision, or a decision about an earlier file. */
export const reviewQueuePatientLinkRowSchema = z.strictObject({
  reportId: z.uuid(),
  patientId: z.uuid(),
  patientLabel: z.string(),
  uploadedAt: z.iso.datetime(),
  /** Always 'unverified' here: the queue lists only undecided rows. `staleDecision` says whether an earlier decision exists. */
  linkState: z.literal('unverified'),
  staleDecision: z.boolean(),
  /** False when the signed-in reviewer is one of the people who registered or uploaded this report (D-6): the row is theirs, so it waits for another reviewer. The decide write refuses them too. */
  canDecide: z.boolean(),
});
export type ReviewQueuePatientLinkRow = z.infer<typeof reviewQueuePatientLinkRowSchema>;

/** The finding-review states the queue lists: a stored revision still waiting for review. `complete` and `not-reviewable` never appear here. */
export const reviewQueueFindingStatusSchema = z.enum(['awaiting-review', 'in-progress', 'attention']);
export type ReviewQueueFindingStatus = z.infer<typeof reviewQueueFindingStatusSchema>;

/** One report with a stored structured revision whose findings still need review. Counts only — never a finding's value. */
export const reviewQueueFindingRowSchema = z.strictObject({
  reportId: z.uuid(),
  patientId: z.uuid(),
  patientLabel: z.string(),
  uploadedAt: z.iso.datetime(),
  reviewStatus: reviewQueueFindingStatusSchema,
  totalFindings: z.number().int().min(0),
  unreviewedFindings: z.number().int().min(0),
  heldFindings: z.number().int().min(0),
  /** False when the signed-in reviewer is one of the people who registered or uploaded this report (D-6): the row is theirs, so it waits for another reviewer. The review write refuses them too. */
  canDecide: z.boolean(),
});
export type ReviewQueueFindingRow = z.infer<typeof reviewQueueFindingRowSchema>;

/**
 * The paginated envelopes the review-queue controllers answer with. Named constants, not fresh `paginatedSchema(...)` calls: the
 * response-schema spec spies on the schema's `parse`, so the controller must parse through this same instance, or the spy never sees the
 * call and the real parse runs on the sentinel instead.
 */
export const reviewQueuePatientLinksResponseSchema = paginatedSchema(reviewQueuePatientLinkRowSchema);
export const reviewQueueFindingsResponseSchema = paginatedSchema(reviewQueueFindingRowSchema);
