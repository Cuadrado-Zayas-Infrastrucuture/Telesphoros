import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { KnowledgeDiffPanel } from '@/components/patients/KnowledgeDiffPanel';
import { NOT_SAFE_SENTENCE } from '@/lib/genomicProfileWords';

const auth = { apiFetch: vi.fn() };
vi.mock('@/auth/AuthProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/AuthProvider')>()),
  useAuth: () => auth,
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const EVAL_ID = '11111111-1111-4111-8111-111111111111';
const PATIENT_ID = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  auth.apiFetch.mockReset();
});

describe('KnowledgeDiffPanel (Spec 061 Slice 2)', () => {
  it('fetches GET /api/v1/evaluations/:id/knowledge-diff on demand, renders Before vs Current diff, uses zero reassuring wording, and passes axe', async () => {
    auth.apiFetch.mockResolvedValue(
      json({
        evaluationId: EVAL_ID,
        patientId: PATIENT_ID,
        evaluatedWith: 'a'.repeat(64),
        loadedNow: 'b'.repeat(64),
        status: 'changed',
        materiallyChanged: true,
        previewOnly: true,
        clinicalUse: 'not-approved',
        actionable: false,
        drugDiffs: [
          {
            drug: 'clopidogrel',
            change: 'outcome-changed',
            before: { outcome: 'no-guideline', strength: null, recommendationText: null, reasonCode: 'no-guideline-for-drug' },
            after: { outcome: 'shown', strength: 'Strong', recommendationText: '[Synthetic new CPIC guidance]', reasonCode: null },
          },
          {
            drug: 'warfarin',
            change: 'unchanged',
            before: { outcome: 'shown', strength: 'Strong', recommendationText: '[Synthetic unchanged guidance]', reasonCode: null },
            after: { outcome: 'shown', strength: 'Strong', recommendationText: '[Synthetic unchanged guidance]', reasonCode: null },
          },
        ],
      }),
    );

    const { container } = render(
      <main>
        <h2>Results</h2>
        <h3>clopidogrel</h3>
        <KnowledgeDiffPanel evaluationId={EVAL_ID} />
      </main>,
    );

    expect(auth.apiFetch).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Compare with current guidelines' }));

    expect(auth.apiFetch).toHaveBeenCalledWith(`/api/v1/evaluations/${EVAL_ID}/knowledge-diff`, expect.any(Object));
    expect(await screen.findByText(/Preview only — not saved/)).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Guideline comparison' });
    expect(within(region).getByText('clopidogrel')).toBeInTheDocument();
    expect(within(region).getByText('Outcome changed')).toBeInTheDocument();
    expect(within(region).getByText(/\[Synthetic new CPIC guidance\]/)).toBeInTheDocument();
    expect(within(region).getByText('Unchanged')).toBeInTheDocument();

    const bodyText = (document.body.textContent ?? '').replaceAll(NOT_SAFE_SENTENCE, '');
    expect(bodyText).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows unavailable disclosure when no current knowledge set is loaded', async () => {
    auth.apiFetch.mockResolvedValue(
      json({
        evaluationId: EVAL_ID,
        patientId: PATIENT_ID,
        evaluatedWith: 'a'.repeat(64),
        loadedNow: null,
        status: 'unavailable',
        materiallyChanged: false,
        previewOnly: true,
        clinicalUse: 'not-approved',
        actionable: false,
        drugDiffs: [],
      }),
    );

    render(<KnowledgeDiffPanel evaluationId={EVAL_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'Compare with current guidelines' }));
    expect(await screen.findByText(/Current guidelines are not loaded in this environment/)).toBeInTheDocument();
  });
});
