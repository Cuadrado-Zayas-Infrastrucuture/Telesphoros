import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { HandoverExportPanel } from '@/components/patients/HandoverExportPanel';
import { PatientLabelContext } from '@/lib/patientLabel';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth, SessionEndedError: class SessionEndedError extends Error {} }));

const PATIENT_ID = '22222222-2222-4222-8222-222222222222';
const RESULT_ID = '55555555-5555-4555-8555-555555555555';
const EVALUATION_ID = '66666666-6666-4666-8666-666666666666';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const evaluation = {
  id: EVALUATION_ID,
  reportId: '33333333-3333-4333-8333-333333333333',
  patientId: PATIENT_ID,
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
  results: [
    {
      id: RESULT_ID,
      ordinal: 0,
      drug: 'clopidogrel',
      genes: ['CYP2C19'],
      outcome: 'shown',
      reasonCode: null,
      strength: 'Strong',
      citation: null,
      recommendationText: '[Synthetic verbatim CPIC guidance for clopidogrel]',
      implication: null,
      geneEvidence: null,
    },
  ],
  geneStates: [{ gene: 'CYP2C19', state: 'Poor Metabolizer', phenotype: 'Poor Metabolizer', diplotype: '*2/*2', activityScore: null, reasonCode: null }],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'ks-1', loadedNow: 'ks-1', status: 'same' } },
  actionable: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};
const history = {
  resultId: RESULT_ID,
  evaluationId: EVALUATION_ID,
  patientId: PATIENT_ID,
  basis: ['active'],
  headEntryId: null,
  currentDecisionId: null,
  entries: [],
  clinicalUse: 'not-approved',
  actionable: false,
};
const followups = { currentActor: 'actor-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } };

function show(onClose = vi.fn()) {
  return render(
    <PatientLabelContext.Provider value="SYN-004">
      <main>
        <h2>Genomic profile and medication check</h2>
        <HandoverExportPanel patientId={PATIENT_ID} onClose={onClose} />
      </main>
    </PatientLabelContext.Provider>,
  );
}

beforeEach(() => {
  auth.apiFetch.mockReset();
  auth.apiFetch.mockImplementation(async (input: unknown) => {
    const url = String(input);
    if (url.includes('/clinician-decisions')) return json(history);
    if (url.includes('/api/v1/evaluations')) return json({ data: [evaluation], meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 } });
    if (url.includes('/followups')) return json(followups);
    throw new Error(`unexpected handover read: ${url}`);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('HandoverExportPanel (workflow #13 full panel)', () => {
  it('assembles the summary from the existing reads and copies exactly the text shown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onClose = vi.fn();
    const { container } = show(onClose);

    expect(screen.getByRole('heading', { level: 3, name: 'Patient summary for handover' })).toBeInTheDocument();
    const region = await screen.findByRole('region', { name: 'Patient summary for handover' });
    expect(region.textContent).toContain('Patient summary for handover — SYN-004');
    expect(region.textContent).toContain('Synthetic data only. Clinical use not approved.');
    expect(region.textContent).toContain('- clopidogrel — Recommendation · CYP2C19: Poor Metabolizer');
    expect(region.textContent).toContain('No decision recorded.');
    expect(region.textContent).toContain('No follow-ups recorded yet.');
    expect(region.textContent).toContain('Earlier evaluations are not included.');

    await userEvent.click(screen.getByRole('button', { name: 'Copy handover summary' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(region.textContent);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Close patient summary for handover' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('a failed list read is named with a retry, and the retry assembles the summary', async () => {
    let failResults = true;
    auth.apiFetch.mockImplementation(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/api/v1/evaluations')) {
        if (failResults) return json({ error: { code: 'BOOM' } }, 500);
        return json({ data: [evaluation], meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 } });
      }
      if (url.includes('/clinician-decisions')) return json(history);
      if (url.includes('/followups')) return json(followups);
      throw new Error(`unexpected handover read: ${url}`);
    });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('Stored results could not be loaded. Please retry.');
    failResults = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry handover summary' }));
    const region = await screen.findByRole('region', { name: 'Patient summary for handover' });
    expect(region.textContent).toContain('Patient summary for handover — SYN-004');
  });
});
