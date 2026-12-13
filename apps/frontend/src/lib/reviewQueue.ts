import {
  ErrorCode,
  correctionCreateSchema,
  correctionDtoSchema,
  evaluationDtoSchema,
  paginatedSchema,
  patientLinkDecisionDtoSchema,
  quarantineEntryDtoSchema,
  reviewQueueFindingRowSchema,
  reviewQueuePatientLinkRowSchema,
  reviewQueueReceiptRowSchema,
  structuredFindingReviewCreateSchema,
  structuredPatientLinkSchema,
  structuredPreviewSchema,
  structuredRecordStateSchema,
  type CorrectionDto,
  type EvaluationDto,
  type PatientLinkDecisionDto,
  type QuarantineEntryDto,
  type ReviewQueueFindingRow,
  type ReviewQueuePatientLinkRow,
  type ReviewQueueReceiptRow,
  type StructuredFindingReviewCreate,
  type StructuredPatientLink,
  type StructuredPreview,
  type StructuredRecordState,
} from '@telesphoros/shared-types';
import { z } from 'zod';
import { SubmitError, type ApiFetch } from './api';

/** How many rows one page of a review queue lists. */
export const REVIEW_QUEUE_PAGE_SIZE = 20;

/** `off`: the queue's switch is off in this environment, a state and not a failure. */
export type ReviewQueuePage<T> = { state: 'off' } | { state: 'listed'; total: number; rows: T[] };

/** The error code of a failed response, when it carries one. */
async function errorCode(response: Response): Promise<string | undefined> {
  const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  return typeof failure?.error?.code === 'string' ? failure.error.code : undefined;
}

/**
 * One page of the patient-link queue (workflow item #4, D-1): reports whose link is undecided for the file they hold now, oldest first.
 * 503 SERVICE_UNAVAILABLE is the synthetic-assessment switch off: the section's off state, not a failure.
 */
export async function readPatientLinkQueue(apiFetch: ApiFetch, page: number, signal: AbortSignal): Promise<ReviewQueuePage<ReviewQueuePatientLinkRow>> {
  const response = await apiFetch(`/api/v1/review/patient-links?page=${page}&pageSize=${REVIEW_QUEUE_PAGE_SIZE}`, { signal });
  if (!response.ok) {
    if (response.status === 503 && (await errorCode(response)) === ErrorCode.SERVICE_UNAVAILABLE) return { state: 'off' };
    throw new SubmitError('Patient links could not be loaded.', response.status);
  }
  const result = paginatedSchema(reviewQueuePatientLinkRowSchema).parse(await response.json());
  if (result.meta.page !== page || result.meta.pageSize !== REVIEW_QUEUE_PAGE_SIZE || result.data.length > REVIEW_QUEUE_PAGE_SIZE)
    throw new SubmitError('Patient links could not be loaded.');
  return { state: 'listed', total: result.meta.total, rows: [...result.data].sort((a, b) => (a.uploadedAt < b.uploadedAt ? -1 : a.uploadedAt > b.uploadedAt ? 1 : 0)) };
}

/**
 * One page of the finding-review queue (workflow item #4, D-1): reports with a stored structured revision whose findings still need review,
 * plus ingested receipts still awaiting structured entry, oldest first. Counts only, never a finding's value; a receipt row carries its
 * hold reasons verbatim instead. The same off behaviour as the patient-link queue.
 */
export async function readFindingsQueue(apiFetch: ApiFetch, page: number, signal: AbortSignal): Promise<ReviewQueuePage<ReviewQueueFindingRow | ReviewQueueReceiptRow>> {
  const response = await apiFetch(`/api/v1/review/findings?page=${page}&pageSize=${REVIEW_QUEUE_PAGE_SIZE}`, { signal });
  if (!response.ok) {
    if (response.status === 503 && (await errorCode(response)) === ErrorCode.SERVICE_UNAVAILABLE) return { state: 'off' };
    throw new SubmitError('Findings could not be loaded.', response.status);
  }
  const result = paginatedSchema(z.union([reviewQueueFindingRowSchema, reviewQueueReceiptRowSchema])).parse(await response.json());
  if (result.meta.page !== page || result.meta.pageSize !== REVIEW_QUEUE_PAGE_SIZE || result.data.length > REVIEW_QUEUE_PAGE_SIZE)
    throw new SubmitError('Findings could not be loaded.');
  const at = (row: ReviewQueueFindingRow | ReviewQueueReceiptRow) => ('receiptId' in row ? row.receivedAt : row.uploadedAt);
  return { state: 'listed', total: result.meta.total, rows: [...result.data].sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0)) };
}

/**
 * One page of the quarantine list (workflow item #4, D-4): reports whose link was rejected for the file they hold now and that still have an
 * active evaluation, oldest first. 503 PIPELINE_DISABLED is the pipeline off in this environment: the section's off state, not a failure.
 */
export async function readQuarantine(apiFetch: ApiFetch, page: number, signal: AbortSignal): Promise<ReviewQueuePage<QuarantineEntryDto>> {
  const response = await apiFetch(`/api/v1/patient-link/quarantine?page=${page}&pageSize=${REVIEW_QUEUE_PAGE_SIZE}`, { signal });
  if (!response.ok) {
    if (response.status === 503 && (await errorCode(response)) === ErrorCode.PIPELINE_DISABLED) return { state: 'off' };
    throw new SubmitError('Quarantine could not be loaded.', response.status);
  }
  const result = paginatedSchema(quarantineEntryDtoSchema).parse(await response.json());
  if (result.meta.page !== page || result.meta.pageSize !== REVIEW_QUEUE_PAGE_SIZE || result.data.length > REVIEW_QUEUE_PAGE_SIZE)
    throw new SubmitError('Quarantine could not be loaded.');
  return { state: 'listed', total: result.meta.total, rows: [...result.data].sort((a, b) => (a.rejectedAt < b.rejectedAt ? -1 : a.rejectedAt > b.rejectedAt ? 1 : 0)) };
}

/** The stored file's evidence for one report: its patient link, its laboratory report and the fingerprint the decision rests on. */
export async function readStructuredPreview(apiFetch: ApiFetch, reportId: string, signal?: AbortSignal): Promise<StructuredPreview> {
  const response = await apiFetch(`/api/v1/reports/${encodeURIComponent(reportId)}/structured-preview`, { signal });
  if (!response.ok) {
    if (response.status === 422) throw new SubmitError('This file is not a supported synthetic package.', 422);
    throw new SubmitError('The stored file could not be read.', response.status);
  }
  const value = structuredPreviewSchema.parse(await response.json());
  if (value.reportId !== reportId) throw new SubmitError('The stored file could not be read.');
  return value;
}

/** The saved-findings record for one report: its review state, with a decision per finding. */
export async function readStructuredRecord(apiFetch: ApiFetch, reportId: string, signal?: AbortSignal): Promise<StructuredRecordState> {
  const response = await apiFetch(`/api/v1/reports/${encodeURIComponent(reportId)}/structured-preview/record`, { signal });
  if (!response.ok) throw new SubmitError('Saved findings could not be read.', response.status);
  const value = structuredRecordStateSchema.parse(await response.json());
  if (value.reportId !== reportId) throw new SubmitError('Saved findings could not be read.');
  return value;
}

/**
 * Record a patient-link decision for the file the preview pins (workflow item #4, D-3: reviewer-role review, no signer gate). A 409 means the
 * report or patient changed while deciding: nothing was recorded, and the reviewer opens the report again.
 */
export async function decidePatientLink(apiFetch: ApiFetch, reportId: string, body: StructuredPatientLink): Promise<PatientLinkDecisionDto> {
  const checked = structuredPatientLinkSchema.parse(body);
  const response = await apiFetch(`/api/v1/reports/${encodeURIComponent(reportId)}/structured-preview/patient-link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(checked),
  });
  if (!response.ok) {
    if (response.status === 409) throw new SubmitError('The decision could not be recorded. The report or patient changed; open it again before deciding.', 409);
    if (response.status === 403) throw new SubmitError('Your role cannot record this decision.', 403);
    throw new SubmitError('The decision could not be recorded. Please retry.', response.status);
  }
  return patientLinkDecisionDtoSchema.parse(await response.json());
}

/**
 * Record one finding review (workflow item #4, O-3: the write is a ledger record, and the second-person rule is also DB-enforced as SR004).
 * A 409 means the evidence changed or the reviewer is not a second person: nothing was recorded.
 */
export async function reviewFinding(apiFetch: ApiFetch, reportId: string, body: StructuredFindingReviewCreate): Promise<StructuredRecordState> {
  const checked = structuredFindingReviewCreateSchema.parse(body);
  const response = await apiFetch(`/api/v1/reports/${encodeURIComponent(reportId)}/structured-preview/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(checked),
  });
  if (!response.ok) {
    if (response.status === 409) throw new SubmitError('This finding review was refused. The evidence may have changed; reload before deciding again.', 409);
    if (response.status === 403) throw new SubmitError('Your role cannot record this review.', 403);
    throw new SubmitError('The finding review could not be recorded. Please retry.', response.status);
  }
  const value = structuredRecordStateSchema.parse(await response.json());
  if (value.reportId !== reportId) throw new SubmitError('The finding review could not be recorded.');
  return value;
}

/** One evaluation with its correction history, oldest first: the read a retraction's `previousCorrectionId` comes from. */
export async function readEvaluation(apiFetch: ApiFetch, evaluationId: string, signal?: AbortSignal): Promise<EvaluationDto> {
  const response = await apiFetch(`/api/v1/evaluations/${encodeURIComponent(evaluationId)}`, { signal });
  if (!response.ok) throw new SubmitError('The evaluation could not be read.', response.status);
  const value = evaluationDtoSchema.parse(await response.json());
  if (value.id !== evaluationId) throw new SubmitError('The evaluation could not be read.');
  return value;
}

/** The last correction the reviewer saw, or undefined when the evaluation has none: a retraction names it, and the server refuses a stale chain. */
export function lastCorrectionId(evaluation: EvaluationDto): string | undefined {
  return evaluation.corrections.at(-1)?.id;
}

/**
 * Retract a quarantined evaluation as wrong-patient (workflow item #4, D-4). `previousCorrectionId` is the last correction the reviewer saw
 * (omitted when there is none); a 409 means the evaluation changed since it was loaded, and the reviewer reloads it and decides again.
 */
export async function retractEvaluation(apiFetch: ApiFetch, evaluationId: string, previousCorrectionId?: string): Promise<CorrectionDto> {
  const checked = correctionCreateSchema.parse({
    kind: 'retraction',
    reasonCode: 'wrong-patient',
    ...(previousCorrectionId ? { previousCorrectionId } : {}),
  });
  const response = await apiFetch(`/api/v1/evaluations/${encodeURIComponent(evaluationId)}/corrections`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(checked),
  });
  if (!response.ok) {
    if (response.status === 409) throw new SubmitError('This evaluation changed since it was loaded. Reload it and decide again.', 409);
    if (response.status === 403) throw new SubmitError('Your role cannot retract this evaluation.', 403);
    throw new SubmitError('The retraction could not be recorded. Please retry.', response.status);
  }
  return correctionDtoSchema.parse(await response.json());
}
