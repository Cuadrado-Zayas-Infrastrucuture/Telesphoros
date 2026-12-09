import { describe, expect, it } from 'vitest';
import {
  clinicianDecisionHistoryDtoSchema,
  evaluationSummaryDtoSchema,
  type ClinicianDecisionDto,
  type ClinicianDecisionHistoryDto,
  type EvaluationSummaryDto,
} from '@telesphoros/shared-types';
import { formatDecisionRecord } from '@/lib/pgxBasisText';

const SHA = 'a'.repeat(64);
const ACTOR = 'actor-1';
const BANNED_REASSURANCE = /\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i;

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

const BASIS_LINE = 'PGx basis: clopidogrel — Recommendation. Genes: CYP2C19: Poor Metabolizer. Source: cpic-clopidogrel v2022 — Table 2, Poor Metabolizer. Knowledge: ks-1.';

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
    note: { id: '88888888-8888-4888-8888-888888888888', bodySha256: SHA },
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

describe('formatDecisionRecord (workflow #13 first slice)', () => {
  it('the fixtures are valid stored records', () => {
    expect(() => evaluationSummaryDtoSchema.parse(evaluation)).not.toThrow();
    const entry = makeEntry({});
    expect(() => clinicianDecisionHistoryDtoSchema.parse(makeHistory([entry], entry.id))).not.toThrow();
  });

  it('records the current decision exactly as the panel shows it, with the note and the verified basis', () => {
    const entry = makeEntry({});
    const text = formatDecisionRecord(evaluation, result, makeHistory([entry], entry.id), ACTOR, {
      status: 'ready',
      body: 'Discussed with prescriber; continue current dose.',
      redacted: false,
    });
    expect(text).toBe(
      [
        'Decision record — clopidogrel — Recommendation.',
        'Current decision: Accepted.',
        `Recorded ${new Date(entry.createdAt).toLocaleString()} · You.`,
        'Note: Discussed with prescriber; continue current dose.',
        BASIS_LINE,
        'Not approved for clinical use.',
      ].join('\n'),
    );
    expect(text).not.toMatch(BANNED_REASSURANCE);
  });

  it('records reason codes and the review-by date, and names another clinician by the panel label', () => {
    const entry = makeEntry({ response: 'deferred', detailCodes: ['information-needed'], reviewBy: '2026-12-20', createdBy: 'member-abcdef' });
    const text = formatDecisionRecord(evaluation, result, makeHistory([entry], entry.id), 'member-0000', { status: 'failed' });
    expect(text).toContain('Current decision: Deferred.');
    expect(text).toContain('Needs more information first · Review by 2026-12-20.');
    expect(text).toContain(`Recorded ${new Date(entry.createdAt).toLocaleString()} · Clinician CDEF.`);
    expect(text).toContain('Note could not be loaded.');
  });

  it('records an amendment as the current decision, and no note line where there is no note', () => {
    const decision = makeEntry({});
    const amendment = makeEntry({
      id: '99999999-9999-4999-8999-999999999999',
      entryKind: 'amendment',
      previousEntryId: decision.id,
      response: 'modified',
      detailCodes: ['change-dose'],
      note: null,
      createdAt: '2026-12-03T10:00:00.000Z',
    });
    const text = formatDecisionRecord(evaluation, result, makeHistory([decision, amendment], amendment.id), ACTOR, { status: 'none' });
    expect(text).toContain('Current decision: Modified.');
    expect(text).toContain('Different dose, frequency or duration.');
    expect(text).not.toContain('Note:');
  });

  it('a withdrawn decision never appears as current', () => {
    const decision = makeEntry({});
    const withdrawal = makeEntry({
      id: '99999999-9999-4999-8999-999999999999',
      entryKind: 'entered-in-error',
      previousEntryId: decision.id,
      response: null,
      detailCodes: [],
      note: null,
    });
    const text = formatDecisionRecord(evaluation, result, makeHistory([decision, withdrawal], withdrawal.id), ACTOR, { status: 'none' });
    expect(text).toContain('No decision recorded.');
    expect(text).not.toContain('Current decision:');
  });

  it('records "No decision recorded" where there is none', () => {
    const text = formatDecisionRecord(evaluation, result, makeHistory([], null), ACTOR, { status: 'none' });
    expect(text).toBe(['Decision record — clopidogrel — Recommendation.', 'No decision recorded.', BASIS_LINE, 'Not approved for clinical use.'].join('\n'));
  });

  it('returns null while the note is still loading, so the panel cannot copy an incomplete record', () => {
    const entry = makeEntry({});
    expect(formatDecisionRecord(evaluation, result, makeHistory([entry], entry.id), ACTOR, { status: 'loading' })).toBeNull();
  });

  it('names a redacted note with the panel fixed words', () => {
    const entry = makeEntry({});
    const text = formatDecisionRecord(evaluation, result, makeHistory([entry], entry.id), ACTOR, { status: 'ready', body: '', redacted: true });
    expect(text).toContain('Note redacted.');
    expect(text).not.toContain('Note: ');
  });
});
