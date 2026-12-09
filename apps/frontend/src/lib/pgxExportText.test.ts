import { describe, expect, it } from 'vitest';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { NOT_SAFE_SENTENCE } from '@/lib/genomicProfileWords';
import { formatPatientWalletText, formatSbarConsultSummary } from '@/lib/pgxExportText';

const BANNED_REASSURANCE = /\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i;

function makeProfile(overrides?: Partial<GenomicProfileDto>): GenomicProfileDto {
  return {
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
        sources: [
          {
            evaluationId: '22222222-2222-4222-8222-222222222221',
            reportId: '33333333-3333-4333-8333-333333333331',
            evaluatedAt: '2026-12-01T10:00:00.000Z',
            state: 'canonical',
            phenotype: 'Normal Metabolizer',
            diplotype: '*1/*1',
            activityScore: '2.0',
            reasonCode: null,
          },
          {
            evaluationId: '22222222-2222-4222-8222-222222222222',
            reportId: '33333333-3333-4333-8333-333333333332',
            evaluatedAt: '2026-12-01T11:00:00.000Z',
            state: 'canonical',
            phenotype: 'Intermediate Metabolizer',
            diplotype: '*1/*4',
            activityScore: '1.0',
            reasonCode: null,
          },
        ],
      },
    ],
    awaitingLinkReview: [{ evaluationId: '22222222-2222-4222-8222-222222222223', reportId: '44444444-4444-4444-8444-444444444441' }],
    medications: [
      {
        rxcui: '32968',
        name: 'clopidogrel',
        word: 'review',
        knowledgeChanged: true,
        conflict: false,
        results: [
          {
            evaluationId: '22222222-2222-4222-8222-222222222221',
            resultId: '55555555-5555-4555-8555-555555555551',
            outcome: 'shown',
            reasonCode: null,
            strength: 'Strong',
            recommendationText: '[Synthetic verbatim CPIC guidance for clopidogrel]',
            implication: null,
            citation: {
              guidelineId: 'cpic-clopidogrel',
              guidelineVersion: '2022',
              locator: { table: 'Table 2', row: 'Poor Metabolizer' },
              verification: 'verified',
            },
            genes: ['CYP2C19'],
            scope: 'synthetic-patient-signed-knowledge',
          },
        ],
        contextNotices: [
          {
            kind: 'gene-modifier',
            gene: 'CYP2C19',
            effect: 'inhibitor',
            strength: 'strong',
            medication: { rxcui: '7646', name: 'omeprazole', startRecorded: false },
            source: {
              listId: 'fda-cyp-inhibitors',
              source: 'FDA Table of Pharmacogenetic Associations',
              sourceVersion: '2025',
              sourceUrl: 'https://www.fda.gov/drugs/drug-interactions-labeling/drug-development-and-drug-interactions-table-substrates-inhibitors-and-inducers',
              table: 'Table 2',
              row: 'omeprazole',
            },
          },
        ],
      },
      {
        rxcui: '704',
        name: 'amitriptyline',
        word: 'held',
        knowledgeChanged: false,
        conflict: true,
        results: [
          {
            evaluationId: '22222222-2222-4222-8222-222222222222',
            resultId: '55555555-5555-4555-8555-555555555552',
            outcome: 'held',
            reasonCode: 'MISSING_PHENOTYPE',
            strength: null,
            recommendationText: null,
            implication: null,
            citation: null,
            genes: ['CYP2D6'],
            scope: 'synthetic-patient-signed-knowledge',
          },
        ],
      },
    ],
    check: null,
    modifierLists: { loaded: true },
    ...overrides,
  };
}

describe('pgxExportText (Spec 060)', () => {
  it('formats a deterministic Prescriber SBAR consult summary with verbatim CPIC wording, holds, conflicts, modifier notices, and zero reassuring terms', () => {
    const text = formatSbarConsultSummary(makeProfile());

    expect(text).toContain('PGx Consult Summary (SBAR)');
    expect(text).toContain('Synthetic data only. Not approved for clinical use.');
    expect(text).toContain('S — Situation');
    expect(text).toContain('1 of 2 current medications has guidance to review');
    expect(text).toContain('1 report is waiting for review.');
    expect(text).toContain('B — Background (Verified gene basis)');
    expect(text).toContain('CYP2C19: Poor Metabolizer (*2/*2)');
    expect(text).toContain('CYP2D6: Conflict between confirmed reports (requires clinician review)');
    expect(text).toContain('A — Assessment (Active medications & modifiers)');
    expect(text).toContain('clopidogrel — Recommendation');
    expect(text).toContain('[Synthetic verbatim CPIC guidance for clopidogrel]');
    expect(text).toContain('cpic-clopidogrel v2022 — Table 2, Poor Metabolizer');
    expect(text).toContain('Guidelines changed since this result was made.');
    expect(text).toContain('Omeprazole, which this patient takes, strongly lowers CYP2C19 activity.');
    expect(text).toContain('amitriptyline — On hold: needs review');
    expect(text).toContain('R — Next steps');
    expect(text).toContain('Not approved for clinical use.');

    const stripped = text.replaceAll(NOT_SAFE_SENTENCE, '');
    expect(stripped).not.toMatch(BANNED_REASSURANCE);
  });

  it('formats a plain-language Patient PGx Wallet Card summary that preserves holds/conflicts and never uses reassuring wording', () => {
    const text = formatPatientWalletText(makeProfile());

    expect(text).toContain('Patient Pharmacogenomic (PGx) Wallet Card');
    expect(text).toContain('Draft patient handout — Synthetic data only. Not approved for clinical use.');
    expect(text).toContain('CYP2C19: Poor Metabolizer (*2/*2)');
    expect(text).toContain('CYP2D6: Needs clinician review (conflicting reports)');
    expect(text).toContain('clopidogrel');
    expect(text).toContain('amitriptyline');
    expect(text).toContain('Do not start, stop, or change any medication without consulting your prescriber or pharmacist.');

    const stripped = text.replaceAll(NOT_SAFE_SENTENCE, '');
    expect(stripped).not.toMatch(BANNED_REASSURANCE);
  });

  it('discloses when medication modifier lists are not loaded and when no genes or medications are recorded', () => {
    const emptyProfile = makeProfile({
      genes: [],
      medications: [],
      awaitingLinkReview: [],
      modifierLists: { loaded: false },
      capped: true,
    });

    const sbar = formatSbarConsultSummary(emptyProfile);
    expect(sbar).toContain('No confirmed report includes a gene result for this patient.');
    expect(sbar).toContain('No current medications are recorded for this patient.');
    expect(sbar).toContain('Not every report is included here.');
    expect(sbar).toContain('Medication modifiers are not checked yet in this environment.');
    expect(sbar.replaceAll(NOT_SAFE_SENTENCE, '')).not.toMatch(BANNED_REASSURANCE);
  });
});
