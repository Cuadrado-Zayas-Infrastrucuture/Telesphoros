import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PatientAtAGlance } from './PatientAtAGlance';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth }));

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
      genes: ['GENEA'],
      outcome: 'shown',
      reasonCode: null,
      strength: 'Strong',
      citation: { guidelineId: 'drugz-genea' },
      recommendationText: 'Z normal-low.',
      implication: null,
      geneEvidence: null,
    },
    {
      id: '55555555-5555-4555-8555-555555555556',
      ordinal: 1,
      drug: 'drugsecond',
      genes: ['GENEA'],
      outcome: 'shown',
      reasonCode: null,
      strength: 'Strong',
      citation: { guidelineId: 'drugsecond-genea' },
      recommendationText: 'Second drug text.',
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
const heldEvaluation = {
  ...evaluation,
  id: '66666666-6666-4666-8666-666666666667',
  disposition: 'held',
  holdCode: 'gene-absent',
  hold: { message: 'A needed gene result is missing.', reviewerAction: 'Ask the laboratory for it.' },
  results: [],
};
const historyFor = (resultId: string, decided: boolean) => ({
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
const medication = (index: number, status: 'active' | 'stopped') => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index}`,
  entryId: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${index}`,
  patientId,
  version: 1,
  current: true,
  rxcui: '36567',
  listVersion: 'a'.repeat(64),
  status,
  startMonth: '2026-01',
  stopMonth: null,
  source: 'clinician-entered',
  name: 'simvastatin',
  createdAt: '2026-11-01T00:00:00Z',
  createdBy: 'person-1',
});
const followup = (index: number, dueState: 'overdue' | 'upcoming', date: string) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index}`,
  threadId: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${index}`,
  patientId,
  patientLabel: 'SYN-004',
  medicationId: `dddddddd-dddd-4ddd-8ddd-ddddddddddd${index}`,
  medicationName: `drug${index}`,
  decisionId: null,
  version: 1,
  action: 'schedule',
  assessment: null,
  note: 'Synthetic reminder.',
  noteRedacted: false,
  next: { date, timezone: 'America/Puerto_Rico', assignee: 'person-1' },
  createdAt: '2026-11-12T12:00:00.000Z',
  createdBy: 'person-1',
  current: true,
  dueState,
  needsReassignment: false,
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => {
  auth.apiFetch.mockReset();
  auth.apiFetch.mockImplementation(async (input) => {
    const at = String(input);
    if (at.includes('/clinician-decisions')) {
      const resultId = at.split('/evaluation-results/')[1]!.split('/')[0]!;
      return json(historyFor(resultId, resultId === evaluation.results[0]!.id));
    }
    if (at.includes('/medications')) return json({ items: [medication(0, 'active'), medication(1, 'stopped')] });
    if (at.includes('/followups'))
      return json({
        currentActor: 'person-1',
        items: [followup(0, 'overdue', '2026-11-01'), followup(1, 'upcoming', '2026-11-20')],
        page: 1,
        hasMore: false,
        counts: { overdue: 1, today: 0, upcoming: 1, unassigned: 0 },
      });
    if (at.includes('/api/v1/evaluations')) return json({ data: [evaluation, heldEvaluation], meta: { page: 1, pageSize: 10, total: 2, totalPages: 1 } });
    return new Response(JSON.stringify({ error: { code: 'UNAVAILABLE' } }), { status: 503 });
  });
});
afterEach(() => vi.unstubAllEnvs());

// Workflow review #1: one compact line under the patient-page heading, each count a link to its section.
it('shows the counts the page already reads, each linking to its section', async () => {
  render(<PatientAtAGlance patientId={patientId} />);
  const strip = await screen.findByRole('navigation', { name: 'Patient at a glance' });
  expect(strip).toBeVisible();
  const results = screen.getByRole('link', { name: '2 current results' });
  expect(results).toHaveAttribute('href', '#patient-results');
  expect(screen.getByRole('link', { name: '1 held' })).toHaveAttribute('href', '#patient-results');
  expect(screen.getByRole('link', { name: '1 decision recorded' })).toHaveAttribute('href', '#patient-results');
  expect(screen.getByRole('link', { name: 'Next follow-up due 2026-11-01' })).toHaveAttribute('href', '#followups');
  expect(screen.getByRole('link', { name: '1 active medication' })).toHaveAttribute('href', '#medications-heading');
});

it('counts decisions in the synthetic staging too, where they document intent only', async () => {
  vi.stubEnv('VITE_SYNTHETIC_ASSESSMENT', 'true');
  render(<PatientAtAGlance patientId={patientId} />);
  const strip = await screen.findByRole('navigation', { name: 'Patient at a glance' });
  expect(within(strip).getByRole('link', { name: '1 decision recorded' })).toBeVisible();
  expect(within(strip).getByRole('link', { name: '2 current results' })).toBeVisible();
});

it('still counts a recorded decision while some evidence in the organization is under dispute', async () => {
  const answer = auth.apiFetch.getMockImplementation()!;
  auth.apiFetch.mockImplementation(async (input: unknown) =>
    String(input).includes('/api/v1/evaluations')
      ? json({ data: [{ ...evaluation, advisory: { ...evaluation.advisory, activeDisputes: 1 } }], meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 } })
      : answer(input),
  );
  render(<PatientAtAGlance patientId={patientId} />);
  expect(await screen.findByRole('link', { name: '1 decision recorded' })).toBeVisible();
});

it('renders nothing when none of its reads answer', async () => {
  auth.apiFetch.mockImplementation(async () => new Response(JSON.stringify({ error: { code: 'UNAVAILABLE' } }), { status: 503 }));
  render(<PatientAtAGlance patientId={patientId} />);
  // Every read is attempted and fails; the strip stays absent rather than showing zeros.
  await vi.waitFor(() => {
    const urls = auth.apiFetch.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes('/evaluations'))).toBe(true);
    expect(urls.some((url) => url.includes('/medications'))).toBe(true);
    expect(urls.some((url) => url.includes('/followups'))).toBe(true);
  });
  expect(screen.queryByRole('navigation', { name: 'Patient at a glance' })).not.toBeInTheDocument();
});
