import { ErrorCode, evaluationSummaryDtoSchema, paginatedSchema, type EvaluationSummaryDto } from '@telesphoros/shared-types';
import { SubmitError, type ApiFetch } from './api';
import { getPatient } from './patientDemographics';

/** How many held results the home lists; the rest are counted (spec 049 section 3). */
export const HELD_SHOWN = 5;

/** How many held results one page of the held queue lists. */
export const HELD_QUEUE_PAGE_SIZE = 20;

export interface HeldRow {
  evaluationId: string;
  patientId: string;
  /** The patient's synthetic label, or null when it could not be read (the row then shows the identifier, as the Reports list does). */
  label: string | null;
  /** The hold in its fixed words (`hold.message`, then what a reviewer does about it), never text from a report. */
  hold: string;
  /** The two parts of `hold` on their own: why it is held, and the next step (null when the hold names none). */
  holdMessage: string;
  holdAction: string | null;
}

/** One row of the held queue: the worklist row plus what the queue filters and sorts by. */
export interface HeldQueueRow extends HeldRow {
  /** When the evaluation was recorded, so the queue can sort oldest first. */
  createdAt: string;
}

/** `off`: the evaluations route is switched off in this environment (WL-7), a state and not a failure. */
export type HeldResults = { state: 'off' } | { state: 'listed'; total: number; rows: HeldRow[] };
export type HeldQueuePage = { state: 'off' } | { state: 'listed'; total: number; rows: HeldQueueRow[] };

/**
 * The worklist's held results (spec 049 W1 and W2): the current evaluations that are held, across the patients this organization holds,
 * in the order the server lists them. `total` is the server's own count (WL-4).
 */
export async function readHeldResults(apiFetch: ApiFetch, signal: AbortSignal): Promise<HeldResults> {
  const response = await apiFetch(`/api/v1/evaluations?current=true&disposition=held&page=1&pageSize=${HELD_SHOWN}`, { signal });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (response.status === 503 && failure?.error?.code === ErrorCode.PIPELINE_DISABLED) return { state: 'off' };
    throw new SubmitError('Held results could not be loaded.', response.status);
  }
  const page = paginatedSchema(evaluationSummaryDtoSchema).parse(await response.json());
  // An answer that is not what was asked for is shown as a failure, never as a list.
  const unexpected = page.meta.page !== 1 || page.data.length > HELD_SHOWN || page.data.some((evaluation) => evaluation.disposition !== 'held' || !evaluation.current);
  if (unexpected) throw new SubmitError('Held results could not be loaded.');
  const patients = [...new Set(page.data.map((evaluation) => evaluation.patientId))];
  const labels = new Map(await Promise.all(patients.map(async (id) => [id, await labelOf(apiFetch, id, signal)] as const)));
  return {
    state: 'listed',
    total: page.meta.total,
    rows: page.data.map((evaluation) => ({
      evaluationId: evaluation.id,
      patientId: evaluation.patientId,
      label: labels.get(evaluation.patientId) ?? null,
      ...holdWords(evaluation.hold),
    })),
  };
}

/**
 * One page of the held queue: the same current held evaluations, oldest first, with the hold code and recorded date the queue
 * filters and sorts by. The server lists held evaluations oldest first; the page is sorted by recorded date again here, so the
 * order does not depend on the server's.
 */
export async function readHeldResultsPage(apiFetch: ApiFetch, page: number, signal: AbortSignal): Promise<HeldQueuePage> {
  const response = await apiFetch(`/api/v1/evaluations?current=true&disposition=held&page=${page}&pageSize=${HELD_QUEUE_PAGE_SIZE}`, { signal });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (response.status === 503 && failure?.error?.code === ErrorCode.PIPELINE_DISABLED) return { state: 'off' };
    throw new SubmitError('Held results could not be loaded.', response.status);
  }
  const result = paginatedSchema(evaluationSummaryDtoSchema).parse(await response.json());
  const unexpected =
    result.meta.page !== page || result.meta.pageSize !== HELD_QUEUE_PAGE_SIZE || result.data.some((evaluation) => evaluation.disposition !== 'held' || !evaluation.current);
  if (unexpected) throw new SubmitError('Held results could not be loaded.');
  const patients = [...new Set(result.data.map((evaluation) => evaluation.patientId))];
  const labels = new Map(await Promise.all(patients.map(async (id) => [id, await labelOf(apiFetch, id, signal)] as const)));
  return {
    state: 'listed',
    total: result.meta.total,
    rows: [...result.data]
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      .map((evaluation) => ({
        evaluationId: evaluation.id,
        patientId: evaluation.patientId,
        label: labels.get(evaluation.patientId) ?? null,
        ...holdWords(evaluation.hold),
        createdAt: evaluation.createdAt,
      })),
  };
}

/** A hold's fixed words, whole and in its two parts. */
function holdWords(hold: EvaluationSummaryDto['hold']): Pick<HeldRow, 'hold' | 'holdMessage' | 'holdAction'> {
  if (!hold) return { hold: 'On hold.', holdMessage: 'On hold.', holdAction: null };
  return { hold: `${hold.message} ${hold.reviewerAction}`, holdMessage: hold.message, holdAction: hold.reviewerAction };
}

/** The patient's synthetic label, or null when it cannot be read: the row then shows the identifier (WL-9). */
export async function labelOf(apiFetch: ApiFetch, id: string, signal: AbortSignal): Promise<string | null> {
  try {
    return (await getPatient(apiFetch, id, signal)).label;
  } catch {
    return null;
  }
}
