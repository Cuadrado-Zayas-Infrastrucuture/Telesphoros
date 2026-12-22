import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clinicianDecisionHistoryDtoSchema, evaluationSummaryDtoSchema, genomicProfileDtoSchema, paginatedSchema } from '@telesphoros/shared-types';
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

/** A decision history as the API gives it: every patient id is the evaluation's own. The merged-away record's first result has one decision. */
function history(of: Evaluation, resultId: string) {
  const ids = { resultId, evaluationId: of.id, patientId: of.patientId };
  const decided = resultId === goneEvaluation.results[0]!.id;
  const entry = {
    ...ids,
    id: '99999999-9999-4999-8999-999999999999',
    entryKind: 'decision',
    previousEntryId: null,
    response: 'accepted',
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
  };
  return {
    ...ids,
    basis: ['active'],
    headEntryId: decided ? entry.id : null,
    currentDecisionId: decided ? entry.id : null,
    entries: decided ? [entry] : [],
    clinicalUse: 'not-approved',
    actionable: false,
  };
}
const profile = { patientId: KEPT, clinicalUse: 'not-approved', capped: false, genes: [], awaitingLinkReview: [], medications: [], check: null };

function open(evaluations: Evaluation[] = EVALUATIONS.data) {
  const impl = vi.fn<typeof fetch>(async (input) => {
    const { pathname } = new URL(String(input), 'http://synthetic');
    const decision = /^\/api\/v1\/evaluation-results\/([^/]+)\/clinician-decisions$/.exec(pathname);
    if (decision) {
      const of = evaluations.find((item) => item.results.some((result) => result.id === decision[1]));
      return of ? json(history(of, decision[1]!)) : json({}, 404);
    }
    if (pathname === '/api/v1/evaluations') return json(answer(evaluations));
    if (pathname === '/api/v1/result-renders') return json({ stored: 0, duplicates: 0 });
    if (pathname === '/api/v1/followups/availability') return json({ recording: 'enabled' });
    if (pathname === '/api/v1/followups/assignees') return json({ currentActor: 'person-1', items: ['person-1'] });
    if (pathname.endsWith('/followups'))
      return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (pathname.endsWith('/medications')) return json({ items: [] });
    if (pathname.endsWith('/genomic-profile')) return json(profile);
    if (pathname.endsWith('/demographics')) return json({ error: { details: [{ reason: 'no-demographics' }] } }, 404);
    if (pathname === `/api/v1/patients/${KEPT}`)
      return json({ id: KEPT, label: 'SYN-KEPT', createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', mergedInto: null });
    if (pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (pathname.includes('/patients') || pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles: ['clinician'] });
  });
  renderApp(`/patients/${KEPT}`, { signedInAs: ['clinician'], fetchImpl: impl });
  return impl;
}
const results = async () => within(await screen.findByRole('region', { name: 'Recorded results' }));
/** Both the results read and its decision histories have settled once the list, or its error, is on the page. */
const settled = async () => {
  const section = await results();
  await waitFor(() => expect(section.queryByText('Loading stored results…')).toBeNull());
  return section;
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

it('the stand-in answers are valid API answers, so the cases below test the page', () => {
  expect(() => paginatedSchema(evaluationSummaryDtoSchema).parse(EVALUATIONS)).not.toThrow();
  for (const of of EVALUATIONS.data) for (const result of of.results) expect(() => clinicianDecisionHistoryDtoSchema.parse(history(of, result.id))).not.toThrow();
  expect(() => genomicProfileDtoSchema.parse(profile)).not.toThrow();
});

describe('a patient another record was merged into', () => {
  it('lists the results of both records', async () => {
    open();
    const section = await settled();
    expect(section.queryByRole('alert')).toBeNull();
    expect(section.getAllByRole('region', { name: /^Stored result / })).toHaveLength(4);
  });

  it('counts both records at a glance, with the decision kept under the merged-away one', async () => {
    open();
    const glance = await screen.findByRole('navigation', { name: 'Patient at a glance' });
    expect(glance).toHaveTextContent('4 current results');
    expect(glance).toHaveTextContent('1 decision recorded');
  });

  it('names every undecided result, whichever record it belongs to', async () => {
    open();
    const needed = within(await screen.findByRole('region', { name: 'Decisions needed' }));
    expect(needed.getAllByRole('link').map((link) => link.getAttribute('href')?.split('?result=')[1])).toEqual([
      keptEvaluation.results[0]!.id,
      keptEvaluation.results[1]!.id,
      goneEvaluation.results[1]!.id,
    ]);
  });

  it('tells the results and the decision of both records in the timeline', async () => {
    open();
    const timeline = within(await screen.findByRole('region', { name: 'Timeline' }));
    await timeline.findAllByRole('listitem');
    expect(timeline.queryAllByRole('alert').map((line) => line.textContent)).toEqual([]);
    expect(timeline.getAllByRole('link').filter((link) => link.getAttribute('href')?.includes('result=')).length).toBeGreaterThanOrEqual(3);
  });

  it('builds the handover summary from both records', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Patient summary for handover' }));
    const text = await screen.findByText(/Current results/, { selector: 'pre' });
    expect(text.textContent!.match(/Q intermediate\./g)).toHaveLength(2);
    expect(text).not.toHaveTextContent('Current decision could not be loaded.');
  });
});

describe('controls', () => {
  it('a patient nothing was merged into loads', async () => {
    open([keptEvaluation]);
    const section = await settled();
    expect(section.queryByRole('alert')).toBeNull();
    expect(section.getAllByRole('region', { name: /^Stored result / })).toHaveLength(2);
  });

  it('safety: the results of a patient outside the group are refused, and none is shown', async () => {
    open([keptEvaluation, { ...goneEvaluation, patientId: STRANGER }]);
    const section = await settled();
    expect(await section.findByRole('alert')).toHaveTextContent('The stored results did not match this patient.');
    expect(section.queryByRole('region', { name: /^Stored result / })).toBeNull();
  });
});
