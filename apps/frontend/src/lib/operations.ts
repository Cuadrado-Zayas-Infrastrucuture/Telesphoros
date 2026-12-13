import {
  operationsDispositionsDtoSchema,
  operationsKnowledgeDtoSchema,
  operationsLedgerDtoSchema,
  operationsMedicationListReviewDtoSchema,
  operationsReviewQueueDtoSchema,
  type OperationsBucket,
  type OperationsDispositionsDto,
  type OperationsKnowledgeDto,
  type OperationsLedgerDto,
  type OperationsMedicationListReviewDto,
  type OperationsReviewQueueDto,
} from '@telesphoros/shared-types';
import { NotSignedInError, SessionEndedError } from '@/auth/AuthProvider';
import type { ApiFetch } from './api';
import { formatCount } from './usage';

export class OperationsLoadError extends Error {}

/**
 * One section read of the operations overview (workflow item #12, admin only). A reply that breaks the contract is a
 * failure, never a section; the section's own off/not-available states arrive in the body, not as errors.
 */
async function read<T>(apiFetch: ApiFetch, path: string, parse: (body: unknown) => T, signal?: AbortSignal): Promise<T> {
  try {
    const response = await apiFetch(path, { signal });
    if (!response.ok) throw new Error();
    return parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new OperationsLoadError('This section could not be loaded. Please retry.');
  }
}

export const readOperationsReviewQueue = (apiFetch: ApiFetch, signal?: AbortSignal): Promise<OperationsReviewQueueDto> =>
  read(apiFetch, '/api/v1/operations/review-queue', (body) => operationsReviewQueueDtoSchema.parse(body), signal);

export const readOperationsDispositions = (apiFetch: ApiFetch, signal?: AbortSignal): Promise<OperationsDispositionsDto> =>
  read(apiFetch, '/api/v1/operations/dispositions', (body) => operationsDispositionsDtoSchema.parse(body), signal);

export const readOperationsKnowledge = (apiFetch: ApiFetch, signal?: AbortSignal): Promise<OperationsKnowledgeDto> =>
  read(apiFetch, '/api/v1/operations/knowledge', (body) => operationsKnowledgeDtoSchema.parse(body), signal);

export const readOperationsLedger = (apiFetch: ApiFetch, signal?: AbortSignal): Promise<OperationsLedgerDto> =>
  read(apiFetch, '/api/v1/operations/ledger', (body) => operationsLedgerDtoSchema.parse(body), signal);

export const readMedicationListReview = (apiFetch: ApiFetch, signal?: AbortSignal): Promise<OperationsMedicationListReviewDto> =>
  read(apiFetch, '/api/v1/operations/medication-list-review', (body) => operationsMedicationListReviewDtoSchema.parse(body), signal);

/** Records a medication-list review run now; the server fills in the list version and ingredient count. */
export async function recordMedicationListReview(apiFetch: ApiFetch): Promise<OperationsMedicationListReviewDto> {
  try {
    const response = await apiFetch('/api/v1/operations/medication-list-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!response.ok) throw new Error();
    return operationsMedicationListReviewDtoSchema.parse(await response.json());
  } catch (error) {
    if (error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new OperationsLoadError('The review run could not be recorded. Please retry.');
  }
}

/** Whole days since an instant, for a bucket's oldest wait. */
export function ageInDays(oldestAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(oldestAt)) / 86_400_000));
}

/** "3 · oldest waiting 12 days" / "0": a bucket in one line. The count is the server's; the age is fixed arithmetic. */
export function bucketText(bucket: OperationsBucket, now: Date = new Date()): string {
  if (bucket.count === 0 || bucket.oldestAt === null) return formatCount(bucket.count);
  const days = ageInDays(bucket.oldestAt, now);
  return `${formatCount(bucket.count)} · oldest waiting ${days} ${days === 1 ? 'day' : 'days'}`;
}
