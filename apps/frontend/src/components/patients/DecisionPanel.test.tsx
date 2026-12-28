import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clinicianDecisionHistoryDtoSchema,
  evaluationSummaryDtoSchema,
  noteDtoSchema,
  type ClinicianDecisionDto,
  type ClinicianDecisionHistoryDto,
  type EvaluationSummaryDto,
} from '@telesphoros/shared-types';
import { DecisionPanel } from '@/components/patients/DecisionPanel';
import { formatDecisionRecord } from '@/lib/pgxBasisText';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] }));
// Keep the real module's other exports (notably SessionEndedError / NotSignedInError, which the follow-up readers
// test with `instanceof` in their catch blocks): a factory that returns only `useAuth` leaves those undefined, and
// any failed read then throws a second TypeError out of the catch instead of reporting the failure.
vi.mock('@/auth/AuthProvider', async (original) => ({ ...(await original<typeof import('@/auth/AuthProvider')>()), useAuth: () => auth }));

const SHA = 'a'.repeat(64);
const ACTOR = 'actor-1';
const NOTE_ID = '88888888-8888-4888-8888-888888888888';
const NOTE_BODY = 'Discussed with prescriber; continue current dose.';

const result: EvaluationSummaryDto['results'][number] = {
  id: '55555555-5555-4555-8555-555555555555',
  ordinal: 0,
  drug: 'clopidogrel',
  genes: ['CYP2C19'],
  outcome: 'shown',
  reasonCode: null,
  strength: 'Strong',
  citation: {
    guidelineId: 'cpic-clopidogrel',
    guidelineVersion: '2022',
    locator: { table: 'Table 2', row: 'Poor Metabolizer' },
    verification: 'verified',
  },
  recommendationText: '[Synthetic verbatim CPIC guidance for clopidogrel]',
  implication: null,
  geneEvidence: null,
};

const evaluation: EvaluationSummaryDto = {
  id: '66666666-6666-4666-8666-666666666666',
  reportId: '33333333-3333-4333-8333-333333333333',
  patientId: '22222222-2222-4222-8222-222222222222',
  captureId: null,
  acceptance: null,
  disposition: 'evaluated',
  holdCode: null,
  hold: null,
  knowledgeSetId: 'ks-1',
  engineVersion: 'engine-1',
  scope: null,
  clinicalUse: 'not-approved',
  state: 'active',
  supersededBy: null,
  results: [result],
  geneStates: [{ gene: 'CYP2C19', state: 'Poor Metabolizer', phenotype: 'Poor Metabolizer', diplotype: '*2/*2', activityScore: null, reasonCode: null }],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'ks-1', loadedNow: 'ks-1', status: 'same' } },
  actionable: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

function makeEntry(overrides: Partial<ClinicianDecisionDto>): ClinicianDecisionDto {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    resultId: result.id,
    evaluationId: evaluation.id,
    patientId: evaluation.patientId,
    entryKind: 'decision',
    previousEntryId: null,
    response: 'accepted',
    detailCodes: [],
    reviewBy: null,
    vocabularyVersion: 'cdr-v1',
    eligibilityPolicy: 'cdr-eligibility-v1',
    note: { id: NOTE_ID, bodySha256: SHA },
    occurredAt: '2026-12-02T09:00:00.000Z',
    occurredAtSource: 'recorded',
    createdAt: '2026-12-02T09:00:00.000Z',
    createdBy: ACTOR,
    authorRoles: ['clinician'],
    ...overrides,
  };
}

function makeHistory(entries: ClinicianDecisionDto[], headEntryId: string | null): ClinicianDecisionHistoryDto {
  return {
    resultId: result.id,
    evaluationId: evaluation.id,
    patientId: evaluation.patientId,
    basis: ['active'],
    headEntryId,
    currentDecisionId: headEntryId,
    entries,
    clinicalUse: 'not-approved',
    actionable: false,
  };
}

const noteBody = { id: NOTE_ID, body: NOTE_BODY, bodySha256: SHA, redacted: false, createdAt: '2026-12-02T09:00:00.000Z' };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type NoteBehaviour = 'ready' | 'failed' | 'pending';

// A pending note returns the caller's own deferred promise, created before render: the loading UI can
// appear before the note effect fires, so a resolver captured inside this mock may not exist yet when
// the test tries to resolve it.
function installApi(history: ClinicianDecisionHistoryDto | 'fail', note: NoteBehaviour, pendingNote?: Promise<Response>) {
  auth.apiFetch.mockImplementation(async (path: unknown) => {
    // Every reader passes a string path; a call without one is a wiring bug, not a route this mock can answer.
    // Fail loudly with the received value and the caller frames, so a miss names its call site as well as its cause:
    // the check-run summary shows only the message, not the thrown error's own stack.
    if (typeof path !== 'string') {
      const caller = new Error().stack?.split('\n').slice(2, 7).join('\n') ?? '';
      throw new Error(`unexpected apiFetch call without a string path: ${String(path)}\n${caller}`);
    }
    if (path.includes('/clinician-decisions')) return history === 'fail' ? new Response(null, { status: 500 }) : jsonResponse(history);
    if (path === '/api/v1/followups/assignees') return jsonResponse({ currentActor: ACTOR, items: [] });
    if (path === '/api/v1/followups/availability') return jsonResponse({ recording: 'paused' });
    if (path.startsWith('/api/v1/notes/')) {
      if (note === 'failed') return new Response(null, { status: 500 });
      if (note === 'pending') return pendingNote ?? new Promise<Response>(() => undefined);
      return jsonResponse(noteBody);
    }
    throw new Error(`unexpected request: ${path}`);
  });
}

function mockClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

function noteCalls() {
  return auth.apiFetch.mock.calls.filter(([path]) => typeof path === 'string' && path.startsWith('/api/v1/notes/'));
}

function renderPanel(shown: EvaluationSummaryDto = evaluation) {
  const onFollowup = vi.fn();
  render(<DecisionPanel evaluation={shown} result={result} followupBusy={false} onFollowup={onFollowup} onStale={() => undefined} />);
  return { onFollowup };
}

// Block body on purpose: mockReset() returns the mock itself, and a concise-body arrow would return it
// from the hook. Vitest treats a function returned by a beforeEach hook as a cleanup and calls it with no
// arguments after each test, which trips the non-string-path guard in installApi's implementation.
// Returning nothing here means there is no cleanup to call.
beforeEach(() => {
  auth.apiFetch.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DecisionPanel copy decision record (workflow #13 first slice)', () => {
  it('the fixtures are valid stored records', () => {
    expect(() => evaluationSummaryDtoSchema.parse(evaluation)).not.toThrow();
    const entry = makeEntry({});
    expect(() => clinicianDecisionHistoryDtoSchema.parse(makeHistory([entry], entry.id))).not.toThrow();
    expect(() => noteDtoSchema.parse(noteBody)).not.toThrow();
  });

  it('copies exactly the panel current decision, note and verified basis, and reads the note once', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    const entry = makeEntry({});
    const history = makeHistory([entry], entry.id);
    installApi(history, 'ready');
    renderPanel();

    const copyButton = await screen.findByRole('button', { name: 'Copy decision record' });
    await userEvent.click(copyButton);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(screen.getByText('Decision record copied.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(formatDecisionRecord(evaluation, result, history, ACTOR, { status: 'ready', body: NOTE_BODY, redacted: false }));

    // Opening the history shows the same note read, not a second one.
    await userEvent.click(screen.getByRole('button', { name: 'Decision history (1)' }));
    expect(screen.getByText(NOTE_BODY)).toBeInTheDocument();
    expect(noteCalls()).toHaveLength(1);
  });

  it('copies "No decision recorded" where there is none', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    const history = makeHistory([], null);
    installApi(history, 'ready');
    renderPanel();

    const copyButton = await screen.findByRole('button', { name: 'Copy decision record' });
    expect(copyButton).toBeEnabled();
    await userEvent.click(copyButton);
    expect(writeText).toHaveBeenCalledWith(formatDecisionRecord(evaluation, result, history, ACTOR, { status: 'none' }));
    expect(writeText.mock.calls[0]?.[0]).toContain('No decision recorded.');
  });

  it('copies "Note could not be loaded." where the note read failed', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    const entry = makeEntry({});
    const history = makeHistory([entry], entry.id);
    installApi(history, 'failed');
    renderPanel();

    await userEvent.click(await screen.findByRole('button', { name: 'Copy decision record' }));
    expect(writeText).toHaveBeenCalledWith(formatDecisionRecord(evaluation, result, history, ACTOR, { status: 'failed' }));
    expect(writeText.mock.calls[0]?.[0]).toContain('Note could not be loaded.');
  });

  it('a withdrawn decision never appears as current', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    const decision = makeEntry({});
    const withdrawal = makeEntry({
      id: '99999999-9999-4999-8999-999999999999',
      entryKind: 'entered-in-error',
      previousEntryId: decision.id,
      response: null,
      detailCodes: [],
      note: null,
    });
    const history = makeHistory([decision, withdrawal], withdrawal.id);
    installApi(history, 'ready');
    renderPanel();

    await userEvent.click(await screen.findByRole('button', { name: 'Copy decision record' }));
    expect(writeText.mock.calls[0]?.[0]).toContain('No decision recorded.');
    expect(writeText.mock.calls[0]?.[0]).not.toContain('Current decision:');
  });

  it('disables the copy button while the note is still loading, then enables it', async () => {
    mockClipboard(vi.fn().mockResolvedValue(undefined));
    const entry = makeEntry({});
    let resolveNote!: (response: Response) => void;
    const pendingNote = new Promise<Response>((resolve) => {
      resolveNote = resolve;
    });
    installApi(makeHistory([entry], entry.id), 'pending', pendingNote);
    renderPanel();

    const copyButton = await screen.findByRole('button', { name: 'Copy decision record' });
    expect(copyButton).toBeDisabled();
    expect(screen.getByText('Decision note is loading.')).toBeInTheDocument();
    resolveNote(jsonResponse(noteBody));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy decision record' })).toBeEnabled());
  });

  it('disables the copy button with its reason where the history read failed', async () => {
    mockClipboard(vi.fn().mockResolvedValue(undefined));
    installApi('fail', 'ready');
    renderPanel();

    expect(await screen.findByRole('alert')).toHaveTextContent('Decision history could not be loaded. No decision is inferred.');
    expect(screen.getByRole('button', { name: 'Copy decision record' })).toBeDisabled();
    expect(screen.getByText('Copy decision record is unavailable while the decision history cannot be loaded.')).toBeInTheDocument();
  });

  it('reports a clipboard failure with the copied/failed feedback', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    mockClipboard(writeText);
    const entry = makeEntry({});
    installApi(makeHistory([entry], entry.id), 'ready');
    renderPanel();

    await userEvent.click(await screen.findByRole('button', { name: 'Copy decision record' }));
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument();
    expect(screen.getByText('Decision record could not be copied.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});

// Spec 006 FR-006: a dispute refuses only the results that cite the disputed cell. `activeDisputes` counts the whole organization's, so it
// decides nothing here; the history's `basis` is the server's answer for this one result.
describe('DecisionPanel while evidence is under dispute', () => {
  const disputedSomewhere: EvaluationSummaryDto = { ...evaluation, advisory: { ...evaluation.advisory, activeDisputes: 1 } };
  const DISPUTED = 'The evidence is under dispute. You cannot record a new decision for this result.';

  it('a dispute on another guideline cell does not stop a decision on this result', async () => {
    installApi(makeHistory([], null), 'ready');
    renderPanel(disputedSomewhere);
    expect(await screen.findByRole('button', { name: 'Record decision' })).toBeEnabled();
    expect(screen.queryByText(DISPUTED)).not.toBeInTheDocument();
  });

  it('a dispute on the cell this result cites refuses the decision and says why', async () => {
    installApi({ ...makeHistory([], null), basis: ['disputed'] }, 'ready');
    renderPanel(disputedSomewhere);
    expect(await screen.findByText(DISPUTED)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Record decision' })).not.toBeInTheDocument();
  });

  it('a result that is disputed and also corrected names both states', async () => {
    installApi({ ...makeHistory([], null), basis: ['retracted', 'disputed'] }, 'ready');
    renderPanel(disputedSomewhere);
    expect(await screen.findByText('New decisions are unavailable for this result. State: retracted, disputed.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Record decision' })).not.toBeInTheDocument();
  });
});
