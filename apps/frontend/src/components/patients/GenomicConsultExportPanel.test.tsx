import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicConsultExportPanel } from '@/components/patients/GenomicConsultExportPanel';
import { NOT_SAFE_SENTENCE } from '@/lib/genomicProfileWords';

const profile: GenomicProfileDto = {
  patientId: '11111111-1111-4111-8111-111111111111',
  clinicalUse: 'not-approved',
  capped: false,
  genes: [
    {
      gene: 'CYP2C19',
      status: 'resolved',
      sources: [
        {
          evaluationId: '22222222-2222-4222-8222-222222222221',
          reportId: '33333333-3333-4333-8333-333333333331',
          evaluatedAt: '2026-12-01T10:00:00.000Z',
          state: 'canonical',
          phenotype: 'Poor Metabolizer',
          diplotype: '*2/*2',
          activityScore: null,
          reasonCode: null,
        },
      ],
    },
    {
      gene: 'CYP2D6',
      status: 'conflict',
      sources: [],
    },
  ],
  awaitingLinkReview: [],
  medications: [
    {
      rxcui: '32968',
      name: 'clopidogrel',
      word: 'review',
      knowledgeChanged: false,
      conflict: false,
      results: [
        {
          evaluationId: '22222222-2222-4222-8222-222222222221',
          resultId: '55555555-5555-4555-8555-555555555551',
          outcome: 'shown',
          reasonCode: null,
          strength: 'Strong',
          recommendationText: '[Synthetic verbatim CPIC guidance]',
          implication: null,
          citation: { guidelineId: 'syn-clopidogrel', guidelineVersion: '1', locator: { table: 'Table 1' }, verification: 'verified' },
          genes: ['CYP2C19'],
          scope: 'synthetic-patient-signed-knowledge',
        },
      ],
    },
  ],
  check: null,
  modifierLists: { loaded: false },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GenomicConsultExportPanel (Spec 060)', () => {
  it('renders Prescriber SBAR summary and Patient PGx Wallet Card, copies both, triggers print, uses zero reassuring wording, and passes axe', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const onClose = vi.fn();

    const { container } = render(
      <main>
        <h2>Genomic profile and medication check</h2>
        <GenomicConsultExportPanel profile={profile} onClose={onClose} />
      </main>,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'SBAR summary & patient wallet card' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Prescriber SBAR consult summary' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Prescriber SBAR consult summary' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('heading', { level: 4, name: 'Patient PGx wallet card' })).toBeInTheDocument();

    const walletCard = screen.getByRole('article', { name: 'Patient PGx wallet card' });
    expect(within(walletCard).getByText(/CYP2C19/)).toBeInTheDocument();
    expect(within(walletCard).getByText(/Poor Metabolizer/)).toBeInTheDocument();
    expect(within(walletCard).getByText(/Needs clinician review/)).toBeInTheDocument();
    expect(within(walletCard).getByText(/clopidogrel/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Copy SBAR summary' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('PGx Consult Summary (SBAR)'));

    await userEvent.click(screen.getByRole('button', { name: 'Copy patient summary' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Patient Pharmacogenomic (PGx) Wallet Card'));

    await userEvent.click(screen.getByRole('button', { name: 'Print wallet card' }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Close SBAR summary & wallet card' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const bodyText = (document.body.textContent ?? '').replaceAll(NOT_SAFE_SENTENCE, '');
    expect(bodyText).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
    expect(await axe(container)).toHaveNoViolations();
  });
});
