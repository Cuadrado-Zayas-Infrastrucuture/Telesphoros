import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clinicianDecisionHistoryDtoSchema, evaluationSummaryDtoSchema, genomicProfileDtoSchema, paginatedSchema } from '@telesphoros/shared-types';
import { LIST_WORDS } from '@/lib/genomicProfileWords';
import { RESULTS_WORDS } from '@/lib/words/patient';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

/**
 * The page of a patient another record was merged into. The API answers `GET /evaluations?patientId=` with the results of both records, each
 * under the patient it was made for, and a decision history under that same id (apps/backend/test/patient-merge-results.e2e-spec.ts).
 * EVALUATIONS is that answer as a real API gave it on 2026-12-22 for a synthetic pair. Only the HTTP boundary is a stand-in here.
 */
const KEPT = '21e654a6-db74-4bc0-85bf-7229f104257a';
const GONE = 'b401004c-e0bd-4c0b-92c4-58727e47797d';
const STRANGER = 'd8695938-9937-450d-9732-0b5b2647e9f0';
const KNOWLEDGE = 'cbdc30f4f45b6da6fc80ede4a441df5a35478aee1a35686a7500a74cc09f1ace';
const NOT_LINKABLE = RESULTS_WORDS.en.followupNotLinkable;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const canonical = (gene: string, phenotype: string) => ({ gene, state: 'canonical', phenotype, reasonCode: null });
const IM = canonical('CYP2C19', 'Intermediate Metabolizer');
const NM = canonical('CYP2B6', 'Normal Metabolizer');
const citation = (guidelineId: string, table: string, column: string | null) => ({
  locator: { row: 'Intermediate Metabolizer', table, column },
  sourceUrl: 'https://example.invalid/synthetic',
  guidelineId,
  verification: 'verified',
  guidelineVersion: 'synthetic-1',
});
const evaluation = (ids: { id: string; reportId: string; patientId: string; captureId: string; acceptance: string; q: string; r: string; createdAt: string }) => ({
  id: ids.id,
  reportId: ids.reportId,
  patientId: ids.patientId,
  captureId: ids.captureId,
  acceptance: { id: ids.acceptance, decision: 'accepted', current: true },
  disposition: 'evaluated',
  holdCode: null,
  hold: null,
  knowledgeSetId: KNOWLEDGE,
  engineVersion: 'test-build-1',
  scope: 'synthetic-test-only/1',
  clinicalUse: 'not-approved',
  state: 'active',
  supersededBy: null,
  results: [
    {
      id: ids.q,
      ordinal: 0,
      drug: 'drugq',
      genes: ['CYP2C19'],
      outcome: 'shown',
      reasonCode: null,
      strength: 'Moderate',
      citation: citation('drugq-cyp2c19', 'Synthetic Table Q', null),
      recommendationText: 'Q intermediate.',
      implication: null,
      geneEvidence: [IM],
    },
    {
      id: ids.r,
      ordinal: 1,
      drug: 'drugr',
      genes: ['CYP2C19', 'CYP2B6'],
      outcome: 'shown',
      reasonCode: null,
      strength: 'Strong',
      citation: citation('drugr-cyp2c19-cyp2b6', 'Synthetic Table R', 'Normal Metabolizer'),
      recommendationText: 'R intermediate-normal.',
      implication: null,
      geneEvidence: [IM, NM],
    },
  ],
  geneStates: [
    { ...NM, diplotype: '*1/*1', activityScore: null },
    { ...IM, diplotype: '*1/*2', activityScore: null },
  ],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: KNOWLEDGE, loadedNow: KNOWLEDGE, status: 'same' } },
  actionable: false,
  createdAt: ids.createdAt,
});
const keptEvaluation = evaluation({
  id: 'e68076f1-4237-4642-bf3f-27cf5a53ded6',
  reportId: '91b221d6-8539-47c3-a632-ac30edf6e9da',
  patientId: KEPT,
  captureId: '4790875c-cd93-4c71-89b5-fbe2e7d221f1',
  acceptance: '75670f9d-71f7-4a43-b7ec-c84651d884f0',
  q: 'a05f1a5b-2771-40ec-b95a-eb96e8f5626e',
  r: '994a6f80-47fe-4231-81bc-7195aa009738',
  createdAt: '2026-12-22T19:02:34.460310Z',
});
const goneEvaluation = evaluation({
  id: '817e9e71-d23d-4ca8-b227-ab4620f6a5c8',
  reportId: 'a2c4216f-5466-4099-b2a2-1174d6824d6a',
  patientId: GONE,
  captureId: 'f6e6bfdb-320b-4bc9-906a-570ebd72a631',
  acceptance: '8ad414c8-5225-4a09-8671-de8fdcef72e6',
  q: '642dfeb0-db0b-412e-be7f-d26955e90868',
  r: '82bbe943-c82d-4593-930f-4e56f979d4b9',
  createdAt: '2026-12-22T19:02:34.871781Z',
});
type Evaluation = typeof keptEvaluation;
const answer = (data: Evaluation[]) => ({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } });
const EVALUATIONS = answer([keptEvaluation, goneEvaluation]);

/** One decision, under the evaluation's own patient, as the API stores it. */
const entry = (of: Evaluation, resultId: string, response = 'accepted') => ({
  resultId,
  evaluationId: of.id,
  patientId: of.patientId,
  id: resultId.replace(/^.{8}/, '99999999'),
  entryKind: 'decision',
  previousEntryId: null,
  response,
  detailCodes: [],
  reviewBy: null,
  vocabularyVersion: 'cdr-v1',
  eligibilityPolicy: 'cdr-eligibility-v1',
  note: null,
  occurredAt: '2026-12-22T19:10:00.000Z',
  occurredAtSource: 'recorded',
  createdAt: '2026-12-22T19:10:00.000Z',
  createdBy: 'person-1',
  authorRoles: ['clinician'],
});
/** A decision history as the API gives it: every patient id is the evaluation's own. */
const history = (of: Evaluation, resultId: string, decided: boolean) => ({
  resultId,
  evaluationId: of.id,
  patientId: of.patientId,
  basis: ['active'],
  headEntryId: decided ? entry(of, resultId).id : null,
  currentDecisionId: decided ? entry(of, resultId).id : null,
  entries: decided ? [entry(of, resultId)] : [],
  clinicalUse: 'not-approved',
  actionable: false,
});
const [KEPT_Q, KEPT_R] = [keptEvaluation.results[0]!.id, keptEvaluation.results[1]!.id];
const [GONE_Q, GONE_R] = [goneEvaluation.results[0]!.id, goneEvaluation.results[1]!.id];

/** The profile is built from both records' evaluations and names no patient but the one asked for. */
const medicine = (name: string, rxcui: string, of: Evaluation, resultId: string) => ({
  rxcui,
  name,
  word: 'review',
  knowledgeChanged: false,
  conflict: false,
  results: [
    {
      evaluationId: of.id,
      resultId,
      outcome: 'shown',
      reasonCode: null,
      strength: 'Moderate',
      recommendationText: '[Synthetic recommendation text]',
      implication: null,
      citation: null,
      genes: ['CYP2C19'],
    },
  ],
});
const profileOf = (patientId: string) => ({
  patientId,
  clinicalUse: 'not-approved',
  capped: false,
  genes: [],
  awaitingLinkReview: [],
  medications: [medicine('syn-medicine-gone', '50001', goneEvaluation, GONE_Q), medicine('syn-medicine-kept', '50002', keptEvaluation, KEPT_R)],
  check: null,
});

/** Which record each patient was merged into, or the status its read fails with. */
type Records = Record<string, string | null | number>;
interface Stub {
  evaluations: Evaluation[];
  records: Records;
  /** The results a decision is recorded on already. */
  decided: string[];
  medicationOwner?: string;
}
const MERGED: Records = { [KEPT]: null, [GONE]: KEPT, [STRANGER]: null };
function open(at: string, options: Partial<Stub> = {}) {
  const stub: Stub = { evaluations: EVALUATIONS.data, records: MERGED, decided: [GONE_Q], ...options };
  const decided = new Set(stub.decided);
  const posted: Array<Record<string, unknown>> = [];
  const impl = vi.fn<typeof fetch>(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://synthetic');
    const decision = /^\/api\/v1\/evaluation-results\/([^/]+)\/clinician-decisions$/.exec(pathname);
    if (decision) {
      const resultId = decision[1]!;
      const of = stub.evaluations.find((item) => item.results.some((result) => result.id === resultId));
      if (!of) return json({}, 404);
      if (init?.method !== 'POST') return json(history(of, resultId, decided.has(resultId)));
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posted.push(body);
      // The API's own rule: a decision carries the evaluation's patient, never the surviving one.
      if (body.patientId !== of.patientId) return json({ error: { details: [{ reason: 'decision-binding-mismatch' }] } }, 409);
      decided.add(resultId);
      return json(entry(of, resultId, String(body.response)), 201);
    }
    if (pathname === '/api/v1/evaluations') return json(answer(stub.evaluations));
    if (pathname === '/api/v1/result-renders') return json({ stored: 0, duplicates: 0 });
    if (pathname === '/api/v1/followups/availability') return json({ recording: 'enabled' });
    if (pathname === '/api/v1/followups/assignees') return json({ currentActor: 'person-1', items: ['person-1'] });
    if (pathname.endsWith('/followups'))
      return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (pathname.endsWith('/medications')) {
      const grouped = new URL(String(input), 'http://synthetic').searchParams.get('scope') === 'group';
      const medication = {
        patientId: stub.medicationOwner,
        id: KEPT_Q,
        entryId: KEPT_R,
        version: 1,
        current: true,
        name: 'synthetic merged medicine',
        rxcui: '5470',
        listVersion: KNOWLEDGE,
        status: 'stopped',
        startMonth: null,
        stopMonth: '2026-12',
        source: 'patient-reported',
        createdBy: 'synthetic',
        createdAt: '2026-12-01T12:00:00.000Z',
      };
      return json({ items: grouped && stub.medicationOwner ? [medication] : [] });
    }
    if (pathname.endsWith('/genomic-profile')) return json(profileOf(pathname.split('/')[4]!));
    if (pathname.endsWith('/demographics')) return json({ error: { details: [{ reason: 'no-demographics' }] } }, 404);
    const patient = /^\/api\/v1\/patients\/([^/]+)$/.exec(pathname)?.[1];
    if (patient && patient in stub.records) {
      const mergedInto = stub.records[patient]!;
      if (typeof mergedInto === 'number') return json({}, mergedInto);
      return json({ id: patient, label: `SYN-${patient.slice(0, 4)}`, createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', mergedInto });
    }
    if (pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (pathname.includes('/patients') || pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles: ['clinician'] });
  });
  renderApp(`/patients/${at}`, { signedInAs: ['clinician'], fetchImpl: impl });
  const reads = (path: string) => impl.mock.calls.filter(([input]) => new URL(String(input), 'http://synthetic').pathname === path).length;
  return { posted, reads };
}
/** The results section once its read has settled: the list, or its error, is on the page. */
const settled = async () => {
  const section = within(await screen.findByRole('region', { name: 'Recorded results' }));
  await waitFor(() => expect(section.queryByText('Loading stored results…')).toBeNull());
  return section;
};
/** The names of the results listed. */
const listed = (section: Awaited<ReturnType<typeof settled>>) => section.queryAllByRole('region', { name: /^Stored result / }).map((region) => region.getAttribute('aria-label'));
/** The one result a link opened, once its decision history is read. */
const openedResult = async () => {
  const section = await settled();
  await section.findByRole('button', { name: 'Record decision' });
  return section;
};
const linkButton = (section: Awaited<ReturnType<typeof settled>>) => section.queryByRole('button', { name: 'Schedule linked follow-up' });
const handover = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Export' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Patient summary for handover' }));
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

it('the stand-in answers are valid API answers, so the cases below test the page', () => {
  expect(() => paginatedSchema(evaluationSummaryDtoSchema).parse(EVALUATIONS)).not.toThrow();
  for (const of of EVALUATIONS.data)
    for (const result of of.results) for (const decided of [true, false]) expect(() => clinicianDecisionHistoryDtoSchema.parse(history(of, result.id, decided))).not.toThrow();
  expect(() => genomicProfileDtoSchema.parse(profileOf(KEPT))).not.toThrow();
});

describe.each([
  ['the surviving record', KEPT],
  ['the merged-away record', GONE],
])('the page of %s', (_name, page) => {
  it('lists the results of both records', async () => {
    open(`${page}?tab=history`);
    const section = await settled();
    expect(section.queryByRole('alert')).toBeNull();
    expect(listed(section)).toHaveLength(4);
  });

  it('names every undecided result, whichever record it belongs to', async () => {
    open(`${page}?tab=history`);
    const needed = within(await screen.findByRole('region', { name: 'Decisions needed' }));
    expect(needed.getAllByRole('link').map((link) => link.getAttribute('href')?.split('?result=')[1])).toEqual([KEPT_Q, KEPT_R, GONE_R]);
  });

  it('tells the results and the decision of both records in the timeline', async () => {
    open(`${page}?tab=history`);
    const timeline = within(await screen.findByRole('region', { name: 'Timeline' }));
    expect(await timeline.findByText(/Decision recorded: Accepted/)).toBeVisible();
    expect(timeline.queryAllByRole('alert').map((line) => line.textContent)).toEqual([]);
  });

  it('builds the handover summary from both records', async () => {
    open(page);
    await handover();
    const text = await screen.findByText(/Current results/, { selector: 'pre' });
    expect(text.textContent!.match(/Q intermediate\./g)).toHaveLength(2);
    expect(text).toHaveTextContent('Accepted');
    expect(text).not.toHaveTextContent('Current decision could not be loaded.');
  });

  it('says in the medicine list which recommendation has a decision, and lists the results no medicine accounts for', async () => {
    open(page);
    // Newest evaluation first, whichever record it is kept under.
    const others = within(await screen.findByRole('list', { name: LIST_WORDS.othersHeading }));
    expect(others.getAllByRole('link').map((link) => link.getAttribute('href')?.split('?result=')[1])).toEqual([GONE_R, KEPT_Q]);
    await waitFor(() => expect(screen.getByRole('button', { name: /^syn-medicine-gone/ })).toHaveTextContent(LIST_WORDS.decided));
    expect(screen.getByRole('button', { name: /^syn-medicine-kept/ })).not.toHaveTextContent(LIST_WORDS.decided);
  });
});

describe('a decision on a result the merged-away record keeps', () => {
  it('is saved under that record, which is the only id the API takes, and offers no linked follow-up', async () => {
    const { posted } = open(`${KEPT}?result=${GONE_R}`);
    const section = await openedResult();
    expect(section.getAllByText(NOT_LINKABLE).length).toBe(1);
    await userEvent.click(section.getByRole('button', { name: 'Record decision' }));
    const form = within(section.getByRole('form', { name: 'Record decision' }));
    expect(form.queryByRole('checkbox', { name: 'Then schedule a linked follow-up (optional)' })).toBeNull();
    // The review date's hint must not send the clinician to a button this result does not have.
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Decision' }), 'deferred');
    expect(form.getByText(/^Saving this review date does not create a reminder\./)).not.toHaveTextContent('Schedule linked follow-up');
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Decision' }), 'accepted');
    await userEvent.click(form.getByRole('button', { name: 'Save decision' }));
    expect(await section.findByText('Current decision: Accepted')).toBeVisible();
    expect(posted).toEqual([expect.objectContaining({ patientId: GONE, evaluationId: goneEvaluation.id, response: 'accepted' })]);
    expect(section.getByText('Decision saved.')).toBeVisible();
    expect(section.getAllByText(NOT_LINKABLE).length).toBe(1);
    expect(linkButton(section)).toBeNull();
  });

  it.each([
    ['the surviving page, a decision the merged-away record keeps', KEPT, GONE_Q, false],
    ['the surviving page, its own decision', KEPT, KEPT_Q, true],
    ['the merged-away page, a decision the surviving record keeps', GONE, KEPT_Q, false],
    ['the merged-away page, its own decision', GONE, GONE_Q, true],
  ])('a follow-up can be linked only on the page of the record that keeps the decision: %s', async (_name, page, result, linkable) => {
    open(`${page}?result=${result}`, { decided: [KEPT_Q, GONE_Q] });
    const section = await openedResult();
    expect(section.getByText('Current decision: Accepted')).toBeVisible();
    expect(linkButton(section) !== null).toBe(linkable);
    expect(section.queryAllByText(NOT_LINKABLE).length).toBe(linkable ? 0 : 1);
  });
});

describe('controls', () => {
  it('a patient nothing was merged into loads, with no read beyond the page’s own', async () => {
    const { reads } = open(`${KEPT}?tab=history`, { evaluations: [keptEvaluation] });
    const section = await settled();
    expect(section.queryByRole('alert')).toBeNull();
    expect(listed(section)).toHaveLength(2);
    expect(reads(`/api/v1/patients/${KEPT}`)).toBe(1);
  });

  const strangers = [keptEvaluation, { ...goneEvaluation, patientId: STRANGER }];
  const REFUSED = 'The stored results did not match this patient.';
  const UNREAD = 'Stored results could not be loaded. Please retry.';
  it.each<[string, Evaluation[], Records, string]>([
    ['of a patient who was never merged', strangers, MERGED, REFUSED],
    ['of a patient merged into someone else', strangers, { ...MERGED, [STRANGER]: 'c0a8f7de-6a0f-4a51-8f43-0d7f3b1f7a11' }, REFUSED],
    ['of a merged record once the merge is undone', EVALUATIONS.data, { ...MERGED, [GONE]: null }, REFUSED],
    ['of a stranger beside a merged record', [...EVALUATIONS.data, { ...goneEvaluation, id: STRANGER, patientId: STRANGER }], MERGED, REFUSED],
    ['of a record that cannot be read', EVALUATIONS.data, { ...MERGED, [GONE]: 500 }, UNREAD],
    ['of a record that does not exist', EVALUATIONS.data, { ...MERGED, [GONE]: 404 }, UNREAD],
  ])('safety: the results %s are refused, and none is shown', async (_name, evaluations, records, message) => {
    open(`${KEPT}?tab=history`, { evaluations, records });
    const section = await settled();
    expect(await section.findByRole('alert')).toHaveTextContent(message);
    expect(listed(section)).toEqual([]);
    const timeline = within(await screen.findByRole('region', { name: 'Timeline' }));
    await timeline.findAllByRole('listitem');
    expect(timeline.queryByText(/Evaluation recorded/)).toBeNull();
  });

  it('safety: a stranger’s results reach neither the medicine list nor the handover summary', async () => {
    open(KEPT, { evaluations: strangers });
    expect(await screen.findByText(LIST_WORDS.othersFailed)).toBeVisible();
    await handover();
    expect(await screen.findByText(REFUSED)).toBeVisible();
    expect(screen.queryByText(/Current results/, { selector: 'pre' })).toBeNull();
  });
});

it('shows merged medications read-only with a link to their owning chart even when management is collapsed', async () => {
  open(KEPT, { medicationOwner: GONE });
  const group = within(await screen.findByRole('region', { name: 'Medications from merged charts' }));
  expect(group.getByText(/The medication check below excludes these entries\./)).toBeVisible();
  expect(group.getByText('Stopped')).toBeVisible();
  expect(group.getByRole('link', { name: /SYN-b401/ })).toHaveAttribute('href', `/patients/${GONE}#medications-heading`);
  expect(group.queryByRole('button', { name: /Correct|Stop/ })).toBeNull();
});
it('withholds medications whose owner cannot be confirmed as a member of this group', async () => {
  open(KEPT, { medicationOwner: STRANGER });
  expect(await screen.findByText('Could not verify medications from merged charts.')).toBeVisible();
  expect(screen.queryByText('synthetic merged medicine')).toBeNull();
});
