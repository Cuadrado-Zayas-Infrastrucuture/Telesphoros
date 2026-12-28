import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Role } from '@telesphoros/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const REVIEW_QUEUE = {
  state: 'ready',
  patientLinks: { count: 2, oldestAt: '2026-12-01T12:00:00.000Z' },
  findings: { count: 1, oldestAt: '2026-12-10T12:00:00.000Z' },
  receiptsAwaitingEntry: { count: 3, oldestAt: '2026-12-11T12:00:00.000Z' },
  quarantine: { count: 0, oldestAt: null },
};
const DISPOSITIONS = {
  state: 'ready',
  held: { count: 4, oldestAt: '2026-11-20T12:00:00.000Z' },
  heldResults: { count: 7, oldestAt: '2026-11-21T12:00:00.000Z' },
  abstainedResults: { count: 1, oldestAt: '2026-12-09T12:00:00.000Z' },
  noGuidelineResults: { count: 5, oldestAt: '2026-12-02T12:00:00.000Z' },
  staleKnowledge: { count: 2, oldestAt: '2026-11-25T12:00:00.000Z' },
};
const KNOWLEDGE = {
  knowledgeSet: { id: 'synthetic-set-1', mode: 'non-production', containsSynthetic: true, projectedAt: null },
  counts: { allowlistedGenes: 18, loadedGenes: 2, therapeuticClasses: 3, guidelines: 2, verifiedCells: 10, heldCells: 1, modifiers: 0 },
};
const LEDGER = { state: 'ready', readiness: 'verifying', contained: false, lastVerifiedAt: null, mode: null, headSeq: null };
const MEDICATION_REVIEW = { lastRun: null, currentList: { version: 'a'.repeat(64), ingredientCount: 6862 }, nextDueAt: '2027-01-12T13:00:00.000Z', overdue: true };
const RECORDED = {
  ...MEDICATION_REVIEW,
  lastRun: { recordedAt: '2026-12-13T18:00:00.000Z', recordedBy: 'admin-sub', listVersion: 'a'.repeat(64), ingredientCount: 6862 },
  overdue: false,
};

/** An API that answers sign-in and each operations section; `failures` names sections that answer 500. */
function api(roles: Role[], failures: string[] = []) {
  const answers: Record<string, unknown> = {
    '/api/v1/operations/review-queue': REVIEW_QUEUE,
    '/api/v1/operations/dispositions': DISPOSITIONS,
    '/api/v1/operations/knowledge': KNOWLEDGE,
    '/api/v1/operations/ledger': LEDGER,
    '/api/v1/operations/medication-list-review': MEDICATION_REVIEW,
  };
  return vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/v1/me') return json({ roles });
    if (path === '/api/v1/me/recovery-scope') return json({ recoveryScope: RECOVERY_SCOPE });
    if (path === '/api/v1/me/profile') return json({ organization: { name: 'Synthetic Clinic Alpha' } });
    if (path === '/api/v1/operations/medication-list-review' && init?.method === 'POST') return json(RECORDED);
    if (path in answers) return failures.includes(path) ? json({}, 500) : json(answers[path]);
    return json({}, 404);
  });
}
const open = (path: string, roles: Role[], fetchImpl: ReturnType<typeof api>) => renderApp(path, { signedInAs: roles, fetchImpl: fetchImpl as unknown as typeof fetch });
const operationsCalls = (fetchImpl: ReturnType<typeof api>) => fetchImpl.mock.calls.filter(([input]) => new URL(String(input)).pathname.startsWith('/api/v1/operations')).length;

describe('Operations', () => {
  it('shows an administrator all five sections in counts and states only', async () => {
    open('/operations', ['admin'], api(['admin']));
    expect(await screen.findByRole('heading', { level: 1, name: 'Operations' })).toBeInTheDocument();
    const queue = await screen.findByRole('region', { name: 'Review queue' });
    expect(await within(queue).findByText(/Ingested receipts awaiting structured entry/)).toBeInTheDocument();
    expect(within(queue).getByText(/3 · oldest waiting/)).toBeInTheDocument();
    const dispositions = await screen.findByRole('region', { name: 'Evaluation dispositions' });
    expect(await within(dispositions).findByText(/Held evaluations/)).toBeInTheDocument();
    expect(within(dispositions).getByText('Held results')).toBeInTheDocument();
    expect(within(dispositions).getByText(/^7 · oldest waiting/)).toBeInTheDocument();
    const knowledge = await screen.findByRole('region', { name: 'Live knowledge set' });
    expect(await within(knowledge).findByText('synthetic-set-1')).toBeInTheDocument();
    expect(within(knowledge).getByText('Non-production')).toBeInTheDocument();
    const ledger = await screen.findByRole('region', { name: 'Ledger verification' });
    expect(await within(ledger).findByText('Never verified.')).toBeInTheDocument();
    const review = await screen.findByRole('region', { name: 'Medication-list review' });
    expect(await within(review).findByText('No medication-list review recorded.')).toBeInTheDocument();
    expect(within(review).getByText(/Yes — no run recorded/)).toBeInTheDocument();
  });

  it('leaves the held-results row out when the API does not send that count yet, and the rest still shows', async () => {
    const { heldResults, ...earlier } = DISPOSITIONS;
    expect(heldResults.count).toBe(7);
    const base = api(['admin']);
    open(
      '/operations',
      ['admin'],
      vi.fn<typeof fetch>(async (input, init) => (new URL(String(input)).pathname === '/api/v1/operations/dispositions' ? json(earlier) : base(input, init))),
    );
    const dispositions = await screen.findByRole('region', { name: 'Evaluation dispositions' });
    expect(await within(dispositions).findByText('Held evaluations')).toBeInTheDocument();
    expect(within(dispositions).queryByText('Held results')).not.toBeInTheDocument();
  });

  it('records a medication-list review run and shows it', async () => {
    open('/operations', ['admin'], api(['admin']));
    const review = await screen.findByRole('region', { name: 'Medication-list review' });
    await userEvent.click(await within(review).findByRole('button', { name: 'Record a review run now' }));
    expect(await within(review).findByText(/· 6,862 ingredients/)).toBeInTheDocument(); // the last-run row; the current-list row starts with the count
    expect(within(review).getByText('admin-sub')).toBeInTheDocument();
  });

  it('fails one section on its own and keeps the others', async () => {
    open('/operations', ['admin'], api(['admin'], ['/api/v1/operations/ledger']));
    const ledger = await screen.findByRole('region', { name: 'Ledger verification' });
    expect(await within(ledger).findByRole('alert')).toHaveTextContent('could not be loaded');
    expect(within(ledger).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Review queue' })).toBeInTheDocument();
    expect(await screen.findByText(/Ingested receipts awaiting structured entry/)).toBeInTheDocument();
  });

  it('is offered to an administrator from the navigation and from Settings', async () => {
    open('/settings', ['admin'], api(['admin']));
    const administration = await screen.findByRole('region', { name: 'Administration' });
    expect(within(administration).getByRole('link', { name: 'See operations' })).toHaveAttribute('href', '/operations');
    expect(screen.getAllByRole('link', { name: /^Operations$/ }).length).toBeGreaterThan(0);
  });

  it('is neither shown nor loaded for any other role, or for a member with no role', async () => {
    for (const roles of [['clinician'], ['reader'], ['reviewer'], []] as Role[][]) {
      const fetchImpl = api(roles);
      const { unmount } = open('/operations', roles, fetchImpl);
      expect(await screen.findByRole('heading', { level: 1, name: 'You do not have access to this page' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^Operations$/ })).not.toBeInTheDocument();
      await waitFor(() => expect(fetchImpl).toHaveBeenCalled());
      expect([roles, operationsCalls(fetchImpl)]).toEqual([roles, 0]);
      unmount();
    }
  });
});
