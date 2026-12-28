import {
  clinicianDecisionCreateSchema,
  clinicianDecisionDtoSchema,
  clinicianDecisionHistoryDtoSchema,
  evaluationSummaryDtoSchema,
  noteDtoSchema,
  paginatedSchema,
  type ClinicianDecisionCreate,
  type ClinicianDecisionHistoryDto,
  type CdrResponse,
  type EvaluationSummaryDto,
} from '@telesphoros/shared-types';
import { SubmitError, type ApiFetch } from './api';
import { getPatient } from './patientDemographics';

export const decisionLabels: Record<CdrResponse, string> = {
  accepted: 'Accepted',
  modified: 'Modified',
  rejected: 'Rejected',
  deferred: 'Deferred',
  'clarification-requested': 'Clarification requested',
};
/**
 * F11 of the pharmacist sign-off packet signed 2026-12-14: what each decision option means, shown before a choice is made so Modified
 * is never confused with Rejected, nor Deferred with Clarification requested. Signed wording, verbatim.
 */
export const decisionGlosses: Record<CdrResponse, string> = {
  accepted: 'Following the CPIC recommendation as written.',
  modified: 'Following the guidance with an adjustment (different drug, dose, or monitoring). Choosing this opens specific change options.',
  rejected: 'Not following the recommendation based on clinical judgment or patient factors.',
  deferred: 'Postponing a decision until a later review or additional clinical data.',
  'clarification-requested': 'Pausing to consult a pharmacist, lab, or prescriber before deciding.',
};
/**
 * F11 signed question line above the decision dropdown. `restingOn` names the gene and phenotype the guidance rests on where the caller
 * has them; without it the signed fallback line is used. No environment write-back capability exists to bind the
 * no-prescription-change clause to, so the signed sentence ships as written in every environment.
 */
export function decisionQuestionLine(drug: string, restingOn?: string): string {
  const anchor = restingOn ? ` (resting on ${restingOn})` : '';
  return `Record your clinical decision regarding the CPIC guidance shown for ${drug}${anchor}. Recording a decision documents your intent here and does not place or change a prescription.`;
}
/**
 * The state of one decision note read, shared by the DecisionPanel and the history list so a note is read once:
 * `none` where the current decision carries no note, `loading` while the read is in flight, `ready` with the body
 * (or the redaction tombstone), `failed` where the read failed.
 */
export type DecisionNoteLoad = { status: 'none' } | { status: 'loading' } | { status: 'ready'; body: string; redacted: boolean } | { status: 'failed' };
/**
 * A saved decision a follow-up is being scheduled for. `guided` marks the second step of recording a decision with its follow-up
 * (specs/038 D14): the decision is already saved by then, and `due` is the review-by date it recorded, offered as the follow-up's date.
 */
export type DecisionLink = { id: string; label: string; guided?: boolean; due?: string | null };

/** Said with a result whose own cited guideline cell is under dispute. */
export const EVIDENCE_DISPUTED = 'The evidence is under dispute. You cannot record a new decision for this result.';
/**
 * Whether a new decision can be recorded on a result, read from what the result list already says, so the page can say it with the result
 * instead of behind a click (specs/038 D4). The API decides again on every write. `reason` is the first thing in the way, in plain words.
 *
 * Disputes are not decided here: `advisory.activeDisputes` counts the whole organization's, and a dispute refuses only the results that cite
 * the disputed cell (spec 006 FR-006). The server says which those are in the decision history's `basis`; see `basisIsActive`.
 */
export function decisionStanding(
  evaluation: Pick<EvaluationSummaryDto, 'current' | 'state' | 'disposition'>,
  result: { outcome: string },
): { open: true; reason: null } | { open: false; reason: string } {
  if (!evaluation.current || evaluation.state !== 'active') return { open: false, reason: 'This is not the current result. You cannot record a new decision for it.' };
  if (evaluation.disposition !== 'evaluated') return { open: false, reason: 'This assessment is on hold. You cannot record a decision for it.' };
  if (result.outcome !== 'shown') return { open: false, reason: 'A decision cannot be recorded here because no recommendation is shown for this drug.' };
  return { open: true, reason: null };
}
/** The server's own answer for one result: nothing (a correction, a dispute on its cited cell, a newer evaluation) stands in the way. */
export const basisIsActive = (history: Pick<ClinicianDecisionHistoryDto, 'basis'>) => history.basis.length === 1 && history.basis[0] === 'active';
const path = (result: string) => `/api/v1/evaluation-results/${encodeURIComponent(result)}/clinician-decisions`;
/** Report processing is off in this environment: a state, not a failure, so nothing offers a retry (specs/041 D4). */
export const RESULTS_PROCESSING_OFF = 'Stored results are unavailable while report processing is disabled.';
const RESULTS_UNREAD = 'Stored results could not be loaded. Please retry.';
/**
 * Whether these patient ids are one patient today. A merge rewrites no record, so each keeps the id it was written for; the patient's own read says
 * which record it was merged into, and a merged group is one level deep. Two ids are the same patient only when both lead to the same surviving
 * record. A record that cannot be read proves nothing: this throws, and the caller shows no result.
 */
async function samePatient(apiFetch: ApiFetch, ids: readonly string[], signal: AbortSignal): Promise<boolean> {
  const records = await Promise.all(ids.map((id) => getPatient(apiFetch, id, signal)));
  if (records.some((record, index) => record.id !== ids[index])) return false;
  return new Set(records.map((record) => record.mergedInto ?? record.id)).size === 1;
}
/**
 * One page of a patient's stored results. After a merge the API answers with the results of every record of the patient, each under its own
 * record's id, so a result under another id is accepted only once `samePatient` has shown it is the same patient. Otherwise nothing is returned.
 * `verified` may hold other ids already proved in the same multi-page read, so later pages do not re-read the same patient records.
 */
export async function readPatientResults(apiFetch: ApiFetch, patient: string, page: number, signal: AbortSignal, verified?: Set<string>) {
  const response = await apiFetch(`/api/v1/evaluations?patientId=${encodeURIComponent(patient)}&page=${page}&pageSize=10`, { signal });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    throw new SubmitError(response.status === 503 && failure?.error?.code === 'PIPELINE_DISABLED' ? RESULTS_PROCESSING_OFF : RESULTS_UNREAD, response.status);
  }
  const result = paginatedSchema(evaluationSummaryDtoSchema).parse(await response.json());
  const mismatch = () => new SubmitError('The stored results did not match this patient.');
  if (result.meta.page !== page || result.meta.pageSize !== 10) throw mismatch();
  const others = [...new Set(result.data.map((item) => item.patientId))].filter((id) => id !== patient && !verified?.has(id));
  if (others.length > 0) {
    const same = await samePatient(apiFetch, [patient, ...others], signal).catch((caught: unknown) => {
      // An ended session and an aborted read keep their own meaning; a record that could not be read leaves the results unread.
      throw caught instanceof SubmitError ? new SubmitError(RESULTS_UNREAD, caught.status) : caught;
    });
    if (!same) throw mismatch();
    for (const id of others) verified?.add(id);
  }
  return result;
}
/** One result's decision history. `patient` is the evaluation's own patient id, which after a merge need not be the id of the page it is shown on. */
export async function readDecisionHistory(apiFetch: ApiFetch, result: string, evaluation: string, patient: string, signal: AbortSignal) {
  const response = await apiFetch(path(result), { signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw new SubmitError('Decision history could not be loaded. Please retry.', response.status);
  }
  const history = clinicianDecisionHistoryDtoSchema.parse(await response.json());
  if (
    history.resultId !== result ||
    history.evaluationId !== evaluation ||
    history.patientId !== patient ||
    history.entries.some((entry) => entry.resultId !== result || entry.evaluationId !== evaluation || entry.patientId !== patient)
  )
    throw new SubmitError('Decision history did not match the selected result.');
  return history;
}
export async function readDecisionNote(apiFetch: ApiFetch, note: { id: string; bodySha256: string }, signal: AbortSignal) {
  const response = await apiFetch(`/api/v1/notes/${encodeURIComponent(note.id)}`, { signal });
  if (!response.ok) {
    await response.body?.cancel();
    throw new SubmitError('Decision note could not be loaded.');
  }
  const value = noteDtoSchema.parse(await response.json());
  if (value.id !== note.id || value.bodySha256 !== note.bodySha256) throw new SubmitError('Decision note did not match the record.');
  return value;
}
export class DecisionUnconfirmed extends Error {}
export async function saveDecision(apiFetch: ApiFetch, result: string, input: ClinicianDecisionCreate) {
  const checked = clinicianDecisionCreateSchema.safeParse(input);
  if (!checked.success) throw new SubmitError(checked.error.issues[0]?.message ?? 'Check the decision fields.');
  let response: Response;
  try {
    response = await apiFetch(path(result), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(checked.data) });
  } catch {
    throw new DecisionUnconfirmed('Save was not confirmed. Your exact entry is kept for retry.');
  }
  if (response.status !== 200 && response.status !== 201) await response.body?.cancel();
  if (response.status === 409) throw new SubmitError('The result or decision history changed. Your draft is kept. Cancel and reload before recording another decision.', 409);
  if (response.status === 403) throw new SubmitError('Your current role or authorship does not allow this entry. Your draft is kept.', 403);
  if (response.status === 400 || response.status === 404)
    throw new SubmitError('This entry was refused. Check the result and decision fields. Your draft is kept.', response.status);
  if (response.status !== 200 && response.status !== 201) throw new DecisionUnconfirmed('Save was not confirmed. Your exact entry is kept for retry.');
  try {
    const stored = clinicianDecisionDtoSchema.parse(await response.json());
    if (
      stored.resultId !== result ||
      stored.patientId !== input.patientId ||
      stored.evaluationId !== input.evaluationId ||
      stored.entryKind !== input.entryKind ||
      stored.previousEntryId !== input.previousEntryId ||
      stored.response !== input.response
    )
      throw new Error();
    return stored;
  } catch {
    throw new DecisionUnconfirmed('Save was not confirmed. Your exact entry is kept for retry.');
  }
}
/** Latest surviving documentation, including an amendment; the server's currentDecisionId is the original decision reference. */
export function currentDecisionEntry(history: ClinicianDecisionHistoryDto) {
  const entries = new Map(history.entries.map((entry) => [entry.id, entry]));
  let head = history.headEntryId ? entries.get(history.headEntryId) : undefined;
  const visited = new Set<string>();
  while (head && !visited.has(head.id)) {
    visited.add(head.id);
    if (head.entryKind !== 'entered-in-error') return head;
    const removed = head.previousEntryId ? entries.get(head.previousEntryId) : undefined;
    head = removed?.previousEntryId ? entries.get(removed.previousEntryId) : undefined;
  }
  return null;
}
