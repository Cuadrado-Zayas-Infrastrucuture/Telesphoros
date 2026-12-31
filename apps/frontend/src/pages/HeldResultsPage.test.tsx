import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { evaluationSummaryDtoSchema, type Role } from '@telesphoros/shared-types';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// Workflow review #3: the held results queue. Hand-written expectations; invented labels and held evaluations the shared schema accepts.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const patient = (index: number) => `cccccccc-cccc-4ccc-8ccc-ccccccccccc${index}`;
const held = (index: number, createdAt: string, holdCode: string, message: string, action: string) => ({
  id: `66666666-6666-4666-8666-66666666666${index}`,
  reportId: `11111111-1111-4111-8111-11111111111${index}`,
  patientId: patient(index),
  captureId: null,
  acceptance: null,
  disposition: 'held',
  holdCode,
  hold: { message, reviewerAction: action },
  knowledgeSetId: 'a'.repeat(64),
  engineVersion: 'sha256-abcdef012345',
  scope: 'synthetic-structured-assessment',
  clinicalUse: 'not-approved',
  state: 'active',
  supersededBy: null,
  results: [],
  geneStates: [],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'set', loadedNow: 'set', status: 'same' } },
  actionable: false,
  createdAt,
});
/** A current report that was evaluated, with one drug shown and the given drugs held: nothing about it is held as a whole. */
const partlyHeld = (index: number, holds: readonly (readonly [drug: string, reasonCode: string])[]) => ({
  ...held(index, '2026-11-03T00:00:00Z', '', '', ''),
  disposition: 'evaluated',
  holdCode: null,
  hold: null,
  results: [['drugq', 'shown', null] as const, ...holds.map(([drug, reasonCode]) => [drug, 'held', reasonCode] as const)].map(([drug, outcome, reasonCode], ordinal) => ({
    id: `77777777-7777-4777-8777-7777777777${index}${ordinal}`,
    ordinal,
    drug,
    genes: ['GENEA'],
    outcome,
    reasonCode,
    strength: null,
    citation: null,
    recommendationText: null,
    implication: null,
    geneEvidence: null,
  })),
});
const GENE_ABSENT = 'A gene result required by this guideline is missing from the report.';
const GENE_ABSENT_STEP = 'Request the missing gene result from the lab.';
const geneAbsent = held(0, '2026-11-04T00:00:00Z', 'gene-absent', 'A needed gene result is missing.', 'Ask the laboratory for it.');
const unsupported = held(
  1,
  '2026-11-02T00:00:00Z',
  'unsupported-source',
  'This stored laboratory report is not a kind this assessment can read.',
  'Use a final report whose findings are resolved diplotypes from a provided assay.',
);
const page = (data: unknown[], total = data.length) => json({ data, meta: { page: 1, pageSize: 20, total, totalPages: Math.ceil(total / 20) } });
const labelled = (id: string) => json({ id, label: `SYN-HELD-${id.slice(-1)}`, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', mergedInto: null });

function open(roles: Role[], answers: { evaluations?: () => Response; patient?: (id: string) => Response } = {}) {
  const fetchImpl = vi.fn<typeof fetch>(async (url) => {
    const at = new URL(String(url), 'http://synthetic');
    if (at.pathname === '/api/v1/evaluations') return (answers.evaluations ?? (() => page([])))();
    if (at.pathname === '/api/v1/followups')
      return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    const one = /^\/api\/v1\/patients\/([0-9a-f-]{36})$/.exec(at.pathname);
    if (one) return (answers.patient ?? labelled)(one[1]!);
    if (at.pathname.includes('/patients') || at.pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles });
  });
  const view = renderApp('/held-results', { signedInAs: roles, fetchImpl });
  return { ...view, fetchImpl };
}

it('the held fixtures are valid evaluation summaries', () => {
  expect(() => evaluationSummaryDtoSchema.parse(geneAbsent)).not.toThrow();
  expect(() => evaluationSummaryDtoSchema.parse(unsupported)).not.toThrow();
  expect(() => evaluationSummaryDtoSchema.parse(partlyHeld(2, [['drugz', 'gene-absent']]))).not.toThrow();
});

it('lists held results oldest first, each with the hold in its fixed words and the way to the patient’s results', async () => {
  const { container } = open(['clinician'], { evaluations: () => page([geneAbsent, unsupported]) });
  expect(await screen.findByRole('heading', { level: 1, name: 'Held results' })).toBeVisible();
  // The rows arrive with the read, after the heading: wait for them instead of reading the list before it lands.
  const links = await screen.findAllByRole('link', { name: /Open held result for/ });
  expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['Open held result for SYN-HELD-1', 'Open held result for SYN-HELD-0']);
  expect(links[0]).toHaveAttribute('href', `/patients/${patient(1)}#patient-results`);
  expect(screen.getByText('A needed gene result is missing. Ask the laboratory for it.')).toBeVisible();
  // The same wording also names the filter option, so check it inside the held row itself.
  const unsupportedRow = screen.getByRole('link', { name: 'Open held result for SYN-HELD-1' }).closest('li');
  expect(unsupportedRow).not.toBeNull();
  expect(within(unsupportedRow as HTMLElement).getByText(/This stored laboratory report is not a kind this assessment can read\./)).toBeVisible();
  expect(screen.getByText('2 reports with held results in all.')).toBeVisible();
  expect(await axe(container)).toHaveNoViolations();
});

it('lists a drug held inside an evaluated report among the reports held as a whole, and its reason can be filtered by', async () => {
  const { fetchImpl } = open(['clinician'], { evaluations: () => page([geneAbsent, partlyHeld(2, [['drugz', 'gene-absent']]), unsupported]) });
  const links = await screen.findAllByRole('link', { name: /Open held result for/ });
  expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['SYN-HELD-1', 'SYN-HELD-2', 'SYN-HELD-0'].map((label) => `Open held result for ${label}`));
  expect(within(links[1]!.closest('li')!).getByText(`drugz: ${GENE_ABSENT} ${GENE_ABSENT_STEP}`)).toBeVisible();
  expect(screen.getByText('3 reports with held results in all.')).toBeVisible();
  await userEvent.selectOptions(screen.getByLabelText('Hold reason'), GENE_ABSENT);
  expect(screen.getAllByRole('link', { name: /Open held result for/ }).map((link) => link.getAttribute('aria-label'))).toEqual(['Open held result for SYN-HELD-2']);
  const [url] = fetchImpl.mock.calls.map(([call]) => new URL(String(call), 'http://synthetic')).filter((at) => at.pathname === '/api/v1/evaluations');
  expect(url!.searchParams.get('held')).toBe('true');
  expect(url!.searchParams.get('current')).toBe('true');
  expect(url!.searchParams.has('disposition')).toBe(false);
});

it('an answer with a report that holds nothing is a failure, not a list', async () => {
  open(['clinician'], { evaluations: () => page([geneAbsent, partlyHeld(2, [])]) });
  expect(await screen.findByText('Held results could not be loaded.')).toBeVisible();
  expect(screen.queryByRole('link', { name: /Open held result for/ })).not.toBeInTheDocument();
});

it('omits clinical-context-required rows from the held queue while preserving actionable holds on the same report', async () => {
  open(['clinician'], {
    evaluations: () =>
      page([
        partlyHeld(2, [
          ['drugz', 'gene-absent'],
          ['drugctx', 'clinical-context-required'],
        ]),
      ]),
  });
  const link = await screen.findByRole('link', { name: 'Open held result for SYN-HELD-2' });
  const row = link.closest('li')!;
  expect(within(row).getByText(`drugz: ${GENE_ABSENT} ${GENE_ABSENT_STEP}`)).toBeVisible();
  expect(within(row).queryByText(/drugctx/)).not.toBeInTheDocument();
});

it('filters by hold reason, and clearing the filter shows every row again', async () => {
  open(['clinician'], { evaluations: () => page([geneAbsent, unsupported]) });
  await screen.findByRole('link', { name: 'Open held result for SYN-HELD-0' });
  const reason = screen.getByLabelText('Hold reason');
  await userEvent.selectOptions(reason, 'This stored laboratory report is not a kind this assessment can read.');
  expect(screen.queryByRole('link', { name: 'Open held result for SYN-HELD-0' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open held result for SYN-HELD-1' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
  expect(screen.getByRole('link', { name: 'Open held result for SYN-HELD-0' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open held result for SYN-HELD-1' })).toBeVisible();
});

it('says so when no results are held', async () => {
  open(['clinician']);
  expect(await screen.findByText('No results are held.')).toBeVisible();
  expect(screen.queryByRole('link', { name: /Open held result for/ })).not.toBeInTheDocument();
});

it('a failed read says so, never looks empty, and its Retry reads held results again', async () => {
  let down = true;
  open(['clinician'], { evaluations: () => (down ? json({ error: { code: 'INTERNAL' } }, 500) : page([geneAbsent])) });
  expect(await screen.findByText('Held results could not be loaded.')).toBeVisible();
  expect(screen.queryByText('No results are held.')).not.toBeInTheDocument();
  down = false;
  await userEvent.click(screen.getByRole('button', { name: 'Retry held results' }));
  expect(await screen.findByRole('link', { name: 'Open held result for SYN-HELD-0' })).toBeVisible();
});

it('a route switched off in this environment is a state, with no retry and no empty sentence', async () => {
  open(['clinician'], { evaluations: () => json({ error: { code: 'PIPELINE_DISABLED', message: 'Lab report processing is switched off.' } }, 503) });
  expect(await screen.findByText('Held results cannot be shown in this environment. This does not mean no results are held.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry held results' })).not.toBeInTheDocument();
  expect(screen.queryByText('No results are held.')).not.toBeInTheDocument();
});
