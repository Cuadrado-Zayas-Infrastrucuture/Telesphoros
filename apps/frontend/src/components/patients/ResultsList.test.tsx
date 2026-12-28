import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clinicianDecisionHistoryDtoSchema, evaluationSummaryDtoSchema, type ClinicianDecisionHistoryDto } from '@telesphoros/shared-types';
import { ResultsList } from './ResultsList';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth }));
// The panel stands in for a decision write the server refused with 409: it reports the result as stale to the list.
vi.mock('./DecisionPanel', () => ({ DecisionPanel: ({ onStale }: { onStale: () => void }) => <button onClick={onStale}>report stale result</button> }));

const patientId = '22222222-2222-4222-8222-222222222222';
const evaluation = {
  id: '66666666-6666-4666-8666-666666666666',
  reportId: '11111111-1111-4111-8111-111111111111',
  patientId,
  captureId: null,
  acceptance: null,
  disposition: 'evaluated',
  holdCode: null,
  hold: null,
  knowledgeSetId: 'a'.repeat(64),
  engineVersion: 'sha256-abcdef012345',
  scope: 'synthetic-structured-assessment',
  clinicalUse: 'not-approved',
  state: 'active',
  supersededBy: null,
  results: [
    {
      id: '55555555-5555-4555-8555-555555555555',
      ordinal: 0,
      drug: 'drugz',
      genes: ['GENEA', 'GENEB'],
      outcome: 'shown',
      reasonCode: null,
      strength: 'Strong',
      citation: { guidelineId: 'drugz-genea-geneb' },
      recommendationText: 'Z normal-low.',
      implication: null,
      geneEvidence: null,
    },
  ],
  geneStates: [],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'set', loadedNow: 'set', status: 'same' } },
  actionable: false,
  createdAt: '2026-11-04T00:00:00Z',
};
type Fixture = typeof evaluation;
const page = (...data: Fixture[]) => new Response(JSON.stringify({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } }), { status: 200 });
const list = () => page(evaluation);
const variant = (change: { state?: string; current?: boolean; patientLink?: string }): Fixture => ({
  ...evaluation,
  state: change.state ?? evaluation.state,
  current: change.current ?? evaluation.current,
  advisory: { ...evaluation.advisory, patientLink: change.patientLink ?? evaluation.advisory.patientLink },
});
const show = () => render(<ResultsList patientId={patientId} followupBusy={false} onFollowup={() => undefined} />);

beforeEach(() => {
  auth.apiFetch.mockReset();
  auth.apiFetch.mockImplementation(async () => list());
});
afterEach(() => vi.unstubAllEnvs());

it('the fixture is a valid evaluation summary, so the cases below test the list and not the fixture', () => {
  expect(() => evaluationSummaryDtoSchema.parse(evaluation)).not.toThrow();
});

// Specs/038 D4: a result a decision can be recorded on shows its decision controls with the result, without a click. `PANEL` is the stand-in above.
const PANEL = { name: 'report stale result' };

it('shows the decision controls with a current recommendation in an ordinary build, without a click (and in the staging case below)', async () => {
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.getByRole('button', PANEL)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Decision history' })).not.toBeInTheDocument();
  expect(screen.getByText(/Decisions below document intent only/)).toBeVisible();
});

it('offers decisions in the synthetic staging too, documenting intent only', async () => {
  vi.stubEnv('VITE_SYNTHETIC_ASSESSMENT', 'true');
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(within(screen.getByLabelText('Source')).getByText('drugz-genea-geneb · version not recorded')).toBeVisible();
  expect(screen.getByText('Technical details (audit provenance)')).toBeVisible();
  expect(screen.getByRole('button', PANEL)).toBeVisible();
  expect(screen.getByText(/Decisions below document intent only/)).toBeVisible();
  expect(screen.getByText(/Clinical use is not approved/)).toBeVisible();
});

const other = (ordinal: number, drug: string, outcome: string, reasonCode: string | null, text: string | null = null) => ({
  ...evaluation.results[0]!,
  id: `55555555-5555-4555-8555-5555555556${String(ordinal).padStart(2, '0')}`,
  ordinal,
  drug,
  outcome,
  reasonCode,
  strength: outcome === 'shown' ? 'Strong' : null,
  citation: outcome === 'shown' ? evaluation.results[0]!.citation : null,
  recommendationText: text,
});
/** Opens a result's row. The name is what a screen reader hears: the plain drug name, then the outcome in words. */
const openRow = (drug: string, outcome: string) => fireEvent.click(screen.getByRole('button', { name: `${drug}: ${outcome}` }));

// The three ways a drug has no recommendation stay three different things, and none of them offers a decision.
it('held, no guideline and a guideline that gives no recommendation read differently, and each says why no decision can be recorded', async () => {
  const mixed = {
    ...evaluation,
    results: [
      other(0, 'drugheld', 'held', 'cell-disputed'),
      other(1, 'drugnone', 'no-guideline', 'no-guideline-for-drug'),
      other(2, 'drugsilent', 'no-published-recommendation', 'no-published-recommendation'),
    ],
  };
  expect(() => evaluationSummaryDtoSchema.parse(mixed)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(mixed as never));
  show();
  // Every row says its outcome without a click, so the three are told apart at a glance.
  const held = within(await screen.findByRole('region', { name: 'Stored result drugheld' }));
  const none = within(screen.getByRole('region', { name: 'Stored result drugnone' }));
  const silent = within(screen.getByRole('region', { name: 'Stored result drugsilent' }));
  expect(held.getByText('On hold: needs review')).toBeVisible();
  expect(none.getByText('No guideline for this drug')).toBeVisible();
  expect(silent.getByText('The guideline gives no recommendation for this case')).toBeVisible();
  const cases = [
    [held, 'drugheld', 'On hold: needs review', 'The guideline entry for this case is under dispute.'],
    [none, 'drugnone', 'No guideline for this drug', 'The guidelines available in this system do not cover this drug.'],
    [silent, 'drugsilent', 'The guideline gives no recommendation for this case', 'This guideline provides no recommendation for this case.'],
  ] as const;
  for (const [section, drug, outcome, missing] of cases) {
    if (section !== held) openRow(drug, outcome); // the first current result is open already
    expect(section.getByText('A decision cannot be recorded here because no recommendation is shown for this drug.')).toBeVisible();
    expect(section.queryByRole('button', PANEL)).not.toBeInTheDocument();
    expect(section.queryByText('Recommendation')).not.toBeInTheDocument();
    // Each is a gap in the guidelines, not in the patient's report, and the evidence says which.
    const gap = within(section.getByRole('region', { name: 'Missing information and limitations' }));
    expect(gap.getByText(missing)).toBeVisible();
    expect(gap.getByText('From the guidelines and definitions')).toBeVisible();
    expect(gap.queryByText(/From the report/)).not.toBeInTheDocument();
  }
});

// Specs/038 D7: the evidence beside a result is a view of what the result carries. A gene with no usable result is missing, never normal.
it('says which gene results an assessment used, which it lacked and whose gap that is, and assumes nothing for a gene with no state', async () => {
  const partial = {
    ...evaluation,
    geneStates: [
      { gene: 'GENEA', state: 'canonical', phenotype: 'Poor Metabolizer', diplotype: '*2/*3', activityScore: '0.0', reasonCode: null },
      { gene: 'GENEB', state: 'absent', phenotype: null, diplotype: null, activityScore: null, reasonCode: 'gene-absent' },
    ],
    results: [{ ...other(0, 'drugheld', 'held', 'gene-absent'), genes: ['GENEA', 'GENEB', 'GENEC'] }],
  };
  expect(() => evaluationSummaryDtoSchema.parse(partial)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(partial as never));
  show();
  const evidence = within(await screen.findByRole('complementary', { name: 'Evidence for drugheld' }));
  const used = within(evidence.getByRole('region', { name: 'Assessment inputs' }));
  expect(used.getByText(/GENEA: Poor Metabolizer/)).toBeVisible();
  expect(used.getByText('(diplotype: *2/*3; activity score: 0.0)')).toBeVisible();
  expect(used.getByText('GENEC: No result status was saved. No status has been assumed.')).toBeVisible();
  expect(used.getByText('This assessment did not use the medication list or patient demographics. Both are recorded in the chart only.')).toBeVisible();
  expect(used.queryByText(/GENEB/)).not.toBeInTheDocument();
  const gap = within(evidence.getByRole('region', { name: 'Missing information and limitations' }));
  expect(gap.getByText('From the report · GENEB')).toBeVisible();
  // Said once: the result's own reason is the gene's reason.
  expect(gap.getAllByText('A gene result required by this guideline is missing from the report.')).toHaveLength(1);
  expect(gap.getByText('Reviewer next step: Request the missing gene result from the lab.')).toBeVisible();
  expect(evidence.queryByText(/Normal/)).not.toBeInTheDocument();
  expect(
    within(evidence.getByRole('region', { name: 'View source' })).getByText('No guideline text is associated with this outcome, so no guideline source is shown.'),
  ).toBeVisible();
  // Nothing changed, so that part is not shown at all.
  expect(evidence.queryByRole('region', { name: 'What changed?' })).not.toBeInTheDocument();
});

it('a reason this screen does not know is reported as unknown, with no next step invented', async () => {
  const unknown = { ...evaluation, results: [other(0, 'drugheld', 'held', 'some-later-reason')] };
  auth.apiFetch.mockImplementation(async () => page(unknown as never));
  show();
  const gap = within(await screen.findByRole('region', { name: 'Missing information and limitations' }));
  expect(gap.getByText(/This view cannot interpret the reason code/)).toBeVisible();
  expect(gap.getByText('No reviewer action is specified for this status.')).toBeVisible();
});

it('a recommendation says why it applies, and "What changed?" appears only when the guidelines differ or cannot be confirmed', async () => {
  show();
  const evidence = within(await screen.findByRole('complementary', { name: 'Evidence for drugz' }));
  expect(evidence.getByRole('region', { name: 'Why this applies' })).toBeVisible();
  expect(within(evidence.getByRole('region', { name: 'Missing information and limitations' })).getByText('No required information was recorded as missing.')).toBeVisible();
  expect(evidence.queryByRole('region', { name: 'What changed?' })).not.toBeInTheDocument();
});

it.each([
  ['changed', 'The current guideline set differs from the set used for this result. This comparison does not identify what changed.'],
  ['unknown', 'Could not confirm whether this result used the current guideline set.'],
])('guidelines %s: "What changed?" says exactly that', async (status, message) => {
  const fixture = { ...evaluation, advisory: { ...evaluation.advisory, knowledge: { evaluatedWith: 'set', loadedNow: status === 'changed' ? 'next' : null, status } } };
  expect(() => evaluationSummaryDtoSchema.parse(fixture)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(fixture as never));
  show();
  expect(within(await screen.findByRole('region', { name: 'What changed?' })).getByText(message)).toBeVisible();
});

// One result is open at a time, so a long list stays readable and only one decision history is read.
it('twenty-two drugs: every row says its outcome, one result is open, and one decision history is read', async () => {
  const many = { ...evaluation, results: Array.from({ length: 22 }, (_, index) => other(index, `drug${index}`, 'shown', null, `Text for drug${index}.`)) };
  expect(() => evaluationSummaryDtoSchema.parse(many)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(many as never));
  show();
  expect(await screen.findByText('Text for drug0.')).toBeVisible();
  expect(screen.getAllByRole('region', { name: /^Stored result drug/ })).toHaveLength(22);
  expect(screen.getAllByText('Recommendation')).toHaveLength(22);
  expect(screen.getAllByRole('button', PANEL)).toHaveLength(1);
  // A closed row shows its one-line recommendation, so drug21's text is visible in its row even before it is opened; exactly one
  // detail is open, so the technical details appear once.
  expect(screen.getByText('Text for drug21. · Strong')).toBeVisible();
  expect(screen.getAllByText('Technical details (audit provenance)')).toHaveLength(1);
  openRow('drug21', 'Recommendation');
  expect(screen.getByText('Text for drug21.')).toBeVisible();
  expect(screen.getByText('Text for drug0. · Strong')).toBeVisible();
  expect(screen.getAllByRole('button', PANEL)).toHaveLength(1);
  expect(screen.getAllByText('Technical details (audit provenance)')).toHaveLength(1);
  // A re-read (the window regains focus) does not move the reader's choice.
  act(() => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByText('Text for drug21.')).toBeVisible();
  // Closing it leaves every row, and no detail.
  openRow('drug21', 'Recommendation');
  expect(screen.getByText('Text for drug21. · Strong')).toBeVisible();
  expect(screen.queryByRole('button', PANEL)).not.toBeInTheDocument();
  expect(screen.queryByText('Technical details (audit provenance)')).not.toBeInTheDocument();
});

// UI review #5: a closed row shows the first line of the recommendation and its strength, so a long list scans without opening each
// result; the open row does not repeat it, and only the first line is shown.
it('a closed row shows the first line of the recommendation and its strength; the open row shows the full wording once', async () => {
  const two = {
    ...evaluation,
    results: [evaluation.results[0]!, other(1, 'drugsecond', 'shown', null, 'First line here.\nSecond line stays in the detail.')],
  };
  auth.apiFetch.mockImplementation(async () => page(two as never));
  show();
  // The first result is open: its wording is in its detail, not repeated in its row.
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.getAllByText('Z normal-low.')).toHaveLength(1);
  // The closed row shows the first line and the strength, and nothing of the second line.
  expect(screen.getByText('First line here. · Strong')).toBeVisible();
  expect(screen.queryByText(/Second line stays in the detail/)).not.toBeInTheDocument();
  // Opening it shows the full wording in the detail instead of the row line, and the first result's row takes its turn.
  openRow('drugsecond', 'Recommendation');
  expect(screen.getByText('First line here. Second line stays in the detail.')).toBeVisible();
  expect(screen.queryByText('First line here. · Strong')).not.toBeInTheDocument();
  expect(screen.getByText('Z normal-low. · Strong')).toBeVisible();
});

it('a guideline that gives no recommendation shows no recommendation line in its row, even when wording was stored with it', async () => {
  const mixed = {
    ...evaluation,
    results: [evaluation.results[0]!, other(1, 'drugsilent', 'no-published-recommendation', 'no-published-recommendation', 'Stored wording that is not a recommendation.')],
  };
  expect(() => evaluationSummaryDtoSchema.parse(mixed)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(mixed as never));
  show();
  await screen.findByText('Z normal-low.');
  const section = within(screen.getByRole('region', { name: 'Stored result drugsilent' }));
  expect(section.getByText('The guideline gives no recommendation for this case')).toBeVisible();
  expect(section.getByText('No guidance — do not infer')).toBeVisible();
  expect(section.queryByText(/Stored wording/)).not.toBeInTheDocument();
});

it('opens the current result first even when an earlier, withdrawn one is listed above it', async () => {
  const withdrawn = { ...variant({ state: 'retracted', current: false }), id: '66666666-6666-4666-8666-666666666667', results: [other(0, 'drugold', 'shown', null, 'Old text.')] };
  auth.apiFetch.mockImplementation(async () => page(withdrawn as never, evaluation));
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText('Old text.')).not.toBeInTheDocument();
  const closed = screen.getByRole('button', { name: 'drugold: not current, Recommendation' });
  expect(closed).toHaveAttribute('aria-expanded', 'false');
  // A row is a control: it keeps the 44px target (jsdom lays nothing out, so this checks the utility; no hosted browser suite measures a stored result).
  expect(closed).toHaveClass('min-h-control');
});

// Specs/019 adopted (specs/038): the open result's summary is the region whose display is measured. Display only, and only where the
// API records it: not in the synthetic staging, and not for a result whose wording is folded.
it('measures the display of the open current result, named by its drug', async () => {
  show();
  expect(await screen.findByRole('region', { name: 'Recommendation summary for drugz' })).toContainElement(screen.getByText('Z normal-low.'));
});

it('measures nothing in the synthetic staging, where the API does not record it', async () => {
  vi.stubEnv('VITE_SYNTHETIC_ASSESSMENT', 'true');
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByRole('region', { name: /^Recommendation summary/ })).not.toBeInTheDocument();
});

it('measures nothing for a result that is not current: its wording is folded, so it was not displayed', async () => {
  auth.apiFetch.mockImplementation(async () => page(variant({ state: 'retracted', current: false })));
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'drugz: not current, Recommendation' }));
  expect(screen.getByText('This evidence was saved with an earlier result.')).toBeVisible();
  expect(screen.queryByRole('region', { name: /^Recommendation summary/ })).not.toBeInTheDocument();
});

it('opens the result a link named, when it is on the page read', async () => {
  const two = { ...evaluation, results: [other(0, 'drugfirst', 'shown', null, 'First text.'), other(1, 'drugsecond', 'shown', null, 'Second text.')] };
  auth.apiFetch.mockImplementation(async () => page(two as never));
  render(<ResultsList patientId={patientId} followupBusy={false} onFollowup={() => undefined} initialResultId={two.results[1]!.id} />);
  expect(await screen.findByText('Second text.')).toBeVisible();
  // The first result is closed, so its text shows only as its row's one-line recommendation; exactly one detail is open.
  expect(screen.getByText('First text. · Strong')).toBeVisible();
  expect(screen.getAllByText('Technical details (audit provenance)')).toHaveLength(1);
});

// A link names one result. It opens that one wherever it is, or says it is not there: never another drug's result in its place.
describe('a linked result that is not on the first page', () => {
  const first = { ...evaluation, id: 'a1111111-1111-4111-8111-111111111111', results: [other(0, 'drugfirst', 'shown', null, 'First text.')] };
  const second = { ...evaluation, id: 'a2222222-2222-4222-8222-222222222222', results: [other(1, 'drugsecond', 'shown', null, 'Second text.')] };
  const paged = () =>
    auth.apiFetch.mockImplementation(async (path: string) => {
      const at = Number(new URL(path, 'http://synthetic').searchParams.get('page') ?? 1);
      return new Response(JSON.stringify({ data: [at === 2 ? second : first], meta: { page: at, pageSize: 10, total: 11, totalPages: 2 } }));
    });
  const link = (resultId: string, followedLink: string) => (
    <ResultsList patientId={patientId} followupBusy={false} onFollowup={() => undefined} initialResultId={resultId} followedLink={followedLink} />
  );

  it('is found on a later page and opened', async () => {
    paged();
    render(link(second.results[0]!.id, 'one'));
    expect(await screen.findByText('Second text.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^drugfirst/ })).not.toBeInTheDocument();
  });

  it('that is nowhere opens nothing, and says so', async () => {
    paged();
    render(link('55555555-5555-4555-8555-555555555999', 'one'));
    expect(await screen.findByText(/None was opened in its place/)).toBeVisible();
    expect(screen.queryByText('Technical details (audit provenance)')).not.toBeInTheDocument();
  });

  it('opens again when its link is followed again after the reader opened another', async () => {
    paged();
    const view = render(link(second.results[0]!.id, 'one'));
    fireEvent.click(await screen.findByRole('button', { name: /^drugsecond/ }));
    await waitFor(() => expect(screen.queryByText('Second text.')).not.toBeInTheDocument());
    view.rerender(link(second.results[0]!.id, 'two'));
    expect(await screen.findByText('Second text.')).toBeVisible();
  });

  it('does not re-fetch the page it just found a linked result on', async () => {
    paged();
    render(link(second.results[0]!.id, 'one'));
    expect(await screen.findByText('Second text.')).toBeVisible();
    const evalCalls = () => auth.apiFetch.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith('/api/v1/evaluations?'));
    await waitFor(() =>
      expect(evalCalls()).toEqual([`/api/v1/evaluations?patientId=${patientId}&page=1&pageSize=10`, `/api/v1/evaluations?patientId=${patientId}&page=2&pageSize=10`]),
    );
  });

  it('finds a page-1 result again when its link is re-followed from page 2', async () => {
    paged();
    const view = render(link(first.results[0]!.id, 'one'));
    expect(await screen.findByText('First text.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'More results' }));
    expect(await screen.findByRole('button', { name: /^drugsecond/ })).toBeVisible();
    view.rerender(link(first.results[0]!.id, 'two'));
    expect(await screen.findByText('First text.')).toBeVisible();
    expect(screen.queryByText(/None was opened in its place/)).not.toBeInTheDocument();
  });
});

it('an assessment on hold says so with each result, and its decision history stays one click away', async () => {
  const heldEvaluation = {
    ...evaluation,
    disposition: 'held',
    holdCode: 'gene-absent',
    hold: { message: 'A needed gene result is missing.', reviewerAction: 'Ask the laboratory for it.' },
  };
  expect(() => evaluationSummaryDtoSchema.parse(heldEvaluation)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(heldEvaluation as never));
  show();
  expect(await screen.findByText('Held: A needed gene result is missing. Ask the laboratory for it.')).toBeVisible();
  expect(screen.getByText('This assessment is on hold. You cannot record a decision for it.')).toBeVisible();
  expect(screen.queryByRole('button', PANEL)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Decision history' }));
  expect(screen.getByRole('button', PANEL)).toBeVisible();
});

// A result that is not the current one must never read as current guidance: a notice says what happened and what to do, and its wording
// is folded behind a disclosure. A retracted or superseded evaluation is never current (the API derives `current` from the state).
const notCurrent = [
  ['retracted', variant({ state: 'retracted', current: false }), 'Withdrawn. Do not use this result.'],
  ['superseded', variant({ state: 'superseded', current: false }), 'Replaced by a newer result. Do not use this one.'],
  ['patient link rejected', variant({ current: false, patientLink: 'rejected' }), 'This report may belong to another patient. Do not use it.'],
  ['active but not current', variant({ current: false }), 'Not the current result for this report.'],
] as const;

it.each(notCurrent)('%s: a notice, and the wording only behind "View result text (not current)"', async (_name, fixture, notice) => {
  expect(() => evaluationSummaryDtoSchema.parse(fixture)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(fixture));
  show();
  expect(await screen.findByText(notice)).toBeVisible();
  // It is never opened for the reader, and its row says it is not current.
  expect(screen.queryByText('Z normal-low.')).not.toBeInTheDocument();
  // The row says it is not current, and its badge says Recommendation.
  const row = screen.getByRole('button', { name: 'drugz: not current, Recommendation' });
  expect(within(row).getByText('Not current ·')).toBeVisible();
  expect(within(row).getByText('Recommendation')).toBeVisible();
  openRow('drugz', 'not current, Recommendation');
  expect(screen.getByText('Z normal-low.')).not.toBeVisible();
  // Its evidence is labelled as what was stored then, and no decision can be recorded on it: only its history is offered.
  expect(screen.getByText('This evidence was saved with an earlier result.')).toBeVisible();
  expect(screen.getByText('This is not the current result. You cannot record a new decision for it.')).toBeVisible();
  expect(screen.queryByRole('button', PANEL)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Decision history' })).toBeVisible();
  fireEvent.click(screen.getByText('View result text (not current)'));
  expect(screen.getByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText('Current evaluation')).not.toBeInTheDocument();
});

it('a current result made with other guidelines is a caution: the wording stays readable', async () => {
  const changed = { ...evaluation, advisory: { ...evaluation.advisory, knowledge: { evaluatedWith: 'set', loadedNow: 'next', status: 'changed' } } };
  expect(() => evaluationSummaryDtoSchema.parse(changed)).not.toThrow();
  auth.apiFetch.mockImplementation(async () => page(changed));
  show();
  expect(await screen.findByText('The guidelines have changed since this result was made. A pharmacist must check whether it still applies.')).toBeVisible();
  expect(screen.getByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText('View result text (not current)')).not.toBeInTheDocument();
});

it('an unverified patient link is a caution, not a withdrawal: the wording stays readable', async () => {
  auth.apiFetch.mockImplementation(async () => page(variant({ patientLink: 'unverified' })));
  show();
  expect(await screen.findByText('Not yet confirmed that this report belongs to this patient.')).toBeVisible();
  expect(screen.getByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText('View result text (not current)')).not.toBeInTheDocument();
});

it('control: a current result with a verified link has no notice and its wording is shown', async () => {
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.getByText('Current evaluation')).toBeVisible();
  for (const [, , notice] of notCurrent) expect(screen.queryByText(notice)).not.toBeInTheDocument();
  expect(screen.queryByText('View result text (not current)')).not.toBeInTheDocument();
  expect(screen.getByText(/^Updated /)).toBeVisible();
});

const retractedLater = async (trigger: () => void) => {
  auth.apiFetch.mockImplementationOnce(async () => list()).mockImplementation(async () => page(variant({ state: 'retracted', current: false })));
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText('Withdrawn. Do not use this result.')).not.toBeInTheDocument();
  act(trigger);
  expect(await screen.findByText('Withdrawn. Do not use this result.')).toBeVisible();
  expect(screen.getByText('Z normal-low.')).not.toBeVisible();
  // The list read, the DecisionsNeeded history read for the one candidate result, and the re-read on the trigger. The retracted
  // result is no longer a candidate, so its history is not read again.
  expect(auth.apiFetch).toHaveBeenCalledTimes(3);
};

it('re-reads the list when the window regains focus: a retraction made meanwhile shows without a manual reload', async () => {
  await retractedLater(() => window.dispatchEvent(new Event('focus')));
});

it('re-reads the list when the tab becomes visible again', async () => {
  await retractedLater(() => document.dispatchEvent(new Event('visibilitychange')));
});

it('re-reads the list when a decision write was refused because the result changed (409)', async () => {
  auth.apiFetch.mockImplementationOnce(async () => list()).mockImplementation(async () => page(variant({ state: 'retracted', current: false })));
  show();
  fireEvent.click(await screen.findByRole('button', PANEL));
  expect(await screen.findByText('Withdrawn. Do not use this result.')).toBeVisible();
  // The list read, the DecisionsNeeded history read, and the re-read after the refused write.
  expect(auth.apiFetch).toHaveBeenCalledTimes(3);
});

it('a hidden tab does not re-read the list (control for the visibility case)', async () => {
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  // The history read starts in an effect that can run just after the text appears, and hiding the tab does not make it run.
  await vi.waitFor(() => expect(auth.apiFetch).toHaveBeenCalledTimes(2));
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  visibility.mockRestore();
  // The list read and the DecisionsNeeded history read; no re-read, because the tab is hidden.
  expect(auth.apiFetch).toHaveBeenCalledTimes(2);
});

// Specs/041 D4: processing off is a state of this environment, not a failure. It is said once, with no retry; any other failure keeps the retry.
const disabled = () => new Response(JSON.stringify({ error: { code: 'PIPELINE_DISABLED' } }), { status: 503 });
it('says report processing is off as a status, offers no retry, and shows results once a re-read succeeds', async () => {
  auth.apiFetch.mockImplementation(async () => disabled());
  show();
  // The loading placeholder is a status too, so the message is found by its text and then checked for its role.
  expect(await screen.findByText('Stored results are unavailable while report processing is disabled.')).toHaveAttribute('role', 'status');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry stored results' })).not.toBeInTheDocument();
  auth.apiFetch.mockImplementation(async () => list());
  act(() => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText(/report processing is disabled/)).not.toBeInTheDocument();
});
it('keeps the alert and the retry for any other failure', async () => {
  auth.apiFetch.mockImplementationOnce(async () => new Response(JSON.stringify({ error: { code: 'UNAVAILABLE' } }), { status: 503 }));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Stored results could not be loaded. Please retry.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry stored results' }));
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
});

// Spec 044 K2-D3: a stored result made against the signed, real knowledge says so beside the synthetic label, which stays true.
it('labels a stored result made with signed knowledge, and keeps the synthetic label', async () => {
  auth.apiFetch.mockImplementation(async () => page({ ...evaluation, scope: 'synthetic-patient-signed-knowledge' }));
  show();
  expect(await screen.findByText('Real CPIC guideline wording. Fictional patient. Not approved for clinical use.')).toBeVisible();
  expect(screen.getByText(/Stored synthetic results/)).toBeVisible();
});

it('does not label a result made with the synthetic knowledge (control)', async () => {
  show();
  expect(await screen.findByText('Z normal-low.')).toBeVisible();
  expect(screen.queryByText(/Real CPIC guideline wording/)).not.toBeInTheDocument();
});

// Workflow review #2: the results section lists the results a decision can be recorded on and none is recorded on yet,
// each linking straight to its decision form.
it('lists the results with no decision recorded yet at the top, each linking to its decision form', async () => {
  const two = {
    ...evaluation,
    results: [evaluation.results[0]!, other(1, 'drugsecond', 'shown', null, 'Second drug text.')],
  };
  const historyFor = (resultId: string, decided: boolean): ClinicianDecisionHistoryDto => ({
    resultId,
    evaluationId: evaluation.id,
    patientId,
    basis: ['active'],
    headEntryId: decided ? '77777777-7777-4777-8777-777777777777' : null,
    currentDecisionId: decided ? '77777777-7777-4777-8777-777777777777' : null,
    entries: decided
      ? [
          {
            id: '77777777-7777-4777-8777-777777777777',
            resultId,
            evaluationId: evaluation.id,
            patientId,
            entryKind: 'decision',
            previousEntryId: null,
            response: 'accepted',
            detailCodes: [],
            reviewBy: null,
            vocabularyVersion: 'cdr-v1',
            eligibilityPolicy: 'cdr-eligibility-v1',
            note: null,
            occurredAt: '2026-11-05T00:00:00Z',
            occurredAtSource: 'recorded',
            createdAt: '2026-11-05T00:00:00Z',
            createdBy: 'person-1',
            authorRoles: ['clinician'],
          },
        ]
      : [],
    clinicalUse: 'not-approved',
    actionable: false,
  });
  expect(() => clinicianDecisionHistoryDtoSchema.parse(historyFor(evaluation.results[0]!.id, true))).not.toThrow();
  expect(() => clinicianDecisionHistoryDtoSchema.parse(historyFor(other(1, 'drugsecond', 'shown', null).id, false))).not.toThrow();
  auth.apiFetch.mockImplementation(async (input) => {
    const at = String(input);
    if (at.includes('/clinician-decisions')) {
      const resultId = at.split('/evaluation-results/')[1]!.split('/')[0]!;
      return new Response(JSON.stringify(historyFor(resultId, resultId === evaluation.results[0]!.id)), { status: 200 });
    }
    return page(two as never);
  });
  render(
    <MemoryRouter>
      <ResultsList patientId={patientId} followupBusy={false} onFollowup={() => undefined} />
    </MemoryRouter>,
  );
  const queue = within(await screen.findByRole('region', { name: 'Decisions needed' }));
  expect(queue.getByRole('link', { name: 'Record a decision on drugsecond' })).toHaveAttribute('href', '/?result=55555555-5555-4555-8555-555555555601');
  expect(queue.queryByText(/drugz/)).not.toBeInTheDocument();
});

// Spec 006 FR-006: `activeDisputes` counts the whole organization's disputes; only the results that cite a disputed cell are refused.
it('while evidence is under dispute, lists only the undisputed result as needing a decision, and still opens the decision controls', async () => {
  const disputed = other(1, 'drugsecond', 'shown', null, 'Second drug text.');
  const two = { ...evaluation, advisory: { ...evaluation.advisory, activeDisputes: 1 }, results: [evaluation.results[0]!, disputed] };
  auth.apiFetch.mockImplementation(async (input) => {
    const at = String(input);
    if (!at.includes('/clinician-decisions')) return page(two as never);
    const resultId = at.split('/evaluation-results/')[1]!.split('/')[0]!;
    const history: ClinicianDecisionHistoryDto = {
      resultId,
      evaluationId: evaluation.id,
      patientId,
      basis: resultId === disputed.id ? ['disputed'] : ['active'],
      headEntryId: null,
      currentDecisionId: null,
      entries: [],
      clinicalUse: 'not-approved',
      actionable: false,
    };
    return new Response(JSON.stringify(clinicianDecisionHistoryDtoSchema.parse(history)), { status: 200 });
  });
  render(
    <MemoryRouter>
      <ResultsList patientId={patientId} followupBusy={false} onFollowup={() => undefined} />
    </MemoryRouter>,
  );
  const queue = within(await screen.findByRole('region', { name: 'Decisions needed' }));
  expect(queue.getAllByRole('link').map((link) => link.textContent)).toEqual(['Record a decision on drugz']);
  expect(screen.getByRole('button', PANEL)).toBeVisible();
  expect(screen.getByText('Some guideline evidence is under dispute. A result that cites it says so when you open it, and cannot take a new decision.')).toBeVisible();
  expect(screen.queryByText(/New decisions are unavailable/)).not.toBeInTheDocument();
});
