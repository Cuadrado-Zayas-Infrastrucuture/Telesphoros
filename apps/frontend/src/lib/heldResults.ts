import { REASON_MESSAGES, REVIEWER_ACTIONS } from '@telesphoros/cpic-schema/vocabulary';
import { ErrorCode, drugPresentation, evaluationSummaryDtoSchema, paginatedSchema, type EvaluationSummaryDto } from '@telesphoros/shared-types';
import { SubmitError, type ApiFetch } from './api';
import { getPatient } from './patientDemographics';
import { knownReason } from './resultEvidence';

/** How many reports with held results the home lists; the rest are counted (spec 049 section 3). */
const HELD_SHOWN = 5;

/** How many reports with held results one page of the held queue lists. */
export const HELD_QUEUE_PAGE_SIZE = 20;

/** One reason something in a report is held, in its fixed words, never text from a report. */
export interface Hold {
  /** The held drugs this reason is about; empty when the report is held as a whole, before any drug was assessed. */
  drugs: string[];
  message: string;
  /** What a reviewer does about it, or null when no step is specified. */
  action: string | null;
}

/** One current report with anything on hold: held as a whole, or evaluated with at least one drug held. */
export interface HeldRow {
  evaluationId: string;
  patientId: string;
  /** The patient's synthetic label, or null when it could not be read (the row then shows the identifier, as the Reports list does). */
  label: string | null;
  /** Never empty: a report with nothing on hold is not a row. */
  holds: Hold[];
}

/** One row of the held queue: the worklist row plus what the queue filters and sorts by. */
interface HeldQueueRow extends HeldRow {
  /** When the evaluation was recorded, so the queue can sort oldest first. */
  createdAt: string;
}

/** `off`: the evaluations route is switched off in this environment (WL-7), a state and not a failure. */
export type HeldResults = { state: 'off' } | { state: 'listed'; total: number; rows: HeldRow[] };
export type HeldQueuePage = { state: 'off' } | { state: 'listed'; total: number; rows: HeldQueueRow[] };

/**
 * The worklist's held results (spec 049 W1 and W2): the current evaluations with anything on hold, across the patients this organization
 * holds, in the order the server lists them. `total` is the server's own count of those reports (WL-4), not of the drugs held in them.
 */
export async function readHeldResults(apiFetch: ApiFetch, signal: AbortSignal): Promise<HeldResults> {
  const response = await apiFetch(`/api/v1/evaluations?current=true&held=true&page=1&pageSize=${HELD_SHOWN}`, { signal });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (response.status === 503 && failure?.error?.code === ErrorCode.PIPELINE_DISABLED) return { state: 'off' };
    throw new SubmitError('Held results could not be loaded.', response.status);
  }
  const page = paginatedSchema(evaluationSummaryDtoSchema).parse(await response.json());
  // An answer that is not what was asked for is shown as a failure, never as a list.
  const unexpected = page.meta.page !== 1 || page.data.length > HELD_SHOWN || page.data.some((evaluation) => holdsOf(evaluation).length === 0 || !evaluation.current);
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
      holds: holdsOf(evaluation),
    })),
  };
}

/**
 * One page of the held queue: the same current evaluations, oldest first, with the reasons and recorded date the queue
 * filters and sorts by. The server lists held evaluations oldest first; the page is sorted by recorded date again here, so the
 * order does not depend on the server's.
 */
export async function readHeldResultsPage(apiFetch: ApiFetch, page: number, signal: AbortSignal): Promise<HeldQueuePage> {
  const response = await apiFetch(`/api/v1/evaluations?current=true&held=true&page=${page}&pageSize=${HELD_QUEUE_PAGE_SIZE}`, { signal });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (response.status === 503 && failure?.error?.code === ErrorCode.PIPELINE_DISABLED) return { state: 'off' };
    throw new SubmitError('Held results could not be loaded.', response.status);
  }
  const result = paginatedSchema(evaluationSummaryDtoSchema).parse(await response.json());
  const unexpected =
    result.meta.page !== page || result.meta.pageSize !== HELD_QUEUE_PAGE_SIZE || result.data.some((evaluation) => holdsOf(evaluation).length === 0 || !evaluation.current);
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
        holds: holdsOf(evaluation),
        createdAt: evaluation.createdAt,
      })),
  };
}

/**
 * What is on hold in one evaluation: the whole-report hold, or its held results grouped by reason, in the stored order. Empty when nothing
 * is held. A reason this screen does not know is still a hold, and says only that.
 */
export function holdsOf(evaluation: Pick<EvaluationSummaryDto, 'disposition' | 'hold' | 'results'>): Hold[] {
  if (evaluation.disposition === 'held') return [{ drugs: [], message: evaluation.hold?.message ?? 'On hold.', action: evaluation.hold?.reviewerAction ?? null }];
  const holds: Hold[] = [];
  for (const result of evaluation.results) {
    if (result.outcome !== 'held') continue;
    const reason = knownReason(result.reasonCode);
    // Context-gated medicines wait for prescribing-time clinical context rather than lab or pharmacist hold resolution.
    if (reason === 'clinical-context-required') continue;
    const message = reason ? REASON_MESSAGES[reason] : 'On hold.';
    const same = holds.find((hold) => hold.message === message);
    if (same) same.drugs.push(result.drug);
    else holds.push({ drugs: [result.drug], message, action: reason ? REVIEWER_ACTIONS[reason] : null });
  }
  return holds;
}

/** A hold as one line: the drugs it is about, when it is not about the whole report, then why. `ariaLabel` gives the drugs in plain letters. */
export function holdLine(hold: Hold, name: 'displayName' | 'ariaLabel' = 'displayName'): string {
  return hold.drugs.length === 0 ? hold.message : `${hold.drugs.map((drug) => drugPresentation({ name: drug })[name]).join(', ')}: ${hold.message}`;
}

/** The patient's synthetic label, or null when it cannot be read: the row then shows the identifier (WL-9). */
export async function labelOf(apiFetch: ApiFetch, id: string, signal: AbortSignal): Promise<string | null> {
  try {
    return (await getPatient(apiFetch, id, signal)).label;
  } catch {
    return null;
  }
}
