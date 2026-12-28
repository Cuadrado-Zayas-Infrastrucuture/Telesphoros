import { evaluationSummaryDtoSchema, paginatedSchema } from '@telesphoros/shared-types';
import type { ApiFetch } from '@/lib/api';
import { holdsOf } from '@/lib/heldResults';
import { readFollowups } from '@/lib/patientFollowups';

/** Per-patient counts of work that needs a person: current reports with anything on hold, and overdue follow-ups. Counts only, never a summary of a patient. */
export type PatientAttention = Readonly<Record<string, { held: number; overdue: number }>>;

/** One bounded page of evaluations with anything on hold; the evaluations list caps `pageSize` at 100. */
const HELD_PAGE_SIZE = 100;
/** The overdue inbox read is paged through, at most this many pages; more than that reads as capped. */
const OVERDUE_MAX_PAGES = 5;

/**
 * A summary read beside a list (workflow review #8): held results from one page of the evaluations list, overdue follow-ups by paging
 * the inbox read. `capped` says the counts may be short — the roster then omits the badges rather than showing a wrong number — and any
 * failed read throws, so the caller can omit them too. A backend summary endpoint would be the follow-up if volumes ever grow.
 */
export async function readPatientAttention(apiFetch: ApiFetch, signal?: AbortSignal): Promise<{ byPatient: PatientAttention; capped: boolean }> {
  const byPatient: Record<string, { held: number; overdue: number }> = {};
  const add = (patientId: string, key: 'held' | 'overdue') => {
    const entry = byPatient[patientId] ?? { held: 0, overdue: 0 };
    entry[key] += 1;
    byPatient[patientId] = entry;
  };
  const heldResponse = await apiFetch(`/api/v1/evaluations?current=true&held=true&page=1&pageSize=${HELD_PAGE_SIZE}`, { signal });
  if (!heldResponse.ok) throw new Error('Held results could not be read.');
  const heldPage = paginatedSchema(evaluationSummaryDtoSchema).parse(await heldResponse.json());
  if (heldPage.meta.page !== 1 || heldPage.data.some((row) => holdsOf(row).length === 0 || !row.current)) throw new Error('Held results were not as expected.');
  for (const row of heldPage.data) add(row.patientId, 'held');
  let capped = heldPage.meta.total > heldPage.data.length;
  for (let page = 1; page <= OVERDUE_MAX_PAGES; page++) {
    const list = await readFollowups(apiFetch, undefined, page, undefined, signal, { assignment: 'all', status: 'overdue' });
    for (const entry of list.items) if (entry.dueState === 'overdue') add(entry.patientId, 'overdue');
    if (!list.hasMore) break;
    if (page === OVERDUE_MAX_PAGES) capped = true;
  }
  return { byPatient, capped };
}
