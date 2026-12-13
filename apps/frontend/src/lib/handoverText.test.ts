import { describe, expect, it } from 'vitest';
import type { ClinicianDecisionDto, ClinicianDecisionHistoryDto, EvaluationSummaryDto, FollowupDto } from '@telesphoros/shared-types';
import { formatHandoverSummary, type HandoverDecision, type HandoverInput } from '@/lib/handoverText';
import { HANDOVER_WORDS } from '@/lib/words/patient';

const SHA = 'a'.repeat(64);
const ACTOR = 'actor-1';
const GENERATED = new Date('2026-12-13T15:00:00.000Z');
const BANNED_REASSURANCE = /\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i;

const result: EvaluationSummaryDto['results'][number] = {
  id: '55555555-5555-4555-8555-555555555555',
  ordinal: 0,
  drug: 'clopidogrel',
  genes: ['CYP2C19'],
  outcome: 'shown',
  reasonCode: null,
  strength: 'Strong',
  citation: { guidelineId: 'cpic-clopidogrel', guidelineVersion: '2022', locator: { table: 'Table 2', row: 'Poor Metabolizer' }, verification: 'verified' },
  recommendationText: '[Synthetic verbatim CPIC guidance for clopidogrel]\nSecond line stays out of the handover.',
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

function makeFollowup(overrides: Partial<FollowupDto>): FollowupDto {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    threadId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    patientId: evaluation.patientId,
    patientLabel: 'SYN-004',
    medicationId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    medicationName: 'clopidogrel',
    decisionId: null,
    version: 1,
    action: 'document',
    assessment: {
      date: '2026-12-10',
      timezone: 'America/Puerto_Rico',
      response: 'improved',
      symptoms: 'none-reported',
      adherence: 'taking-reported',
      source: 'clinician-assessed',
    },
    note: 'Synthetic note.',
    noteRedacted: false,
    next: { date: '2026-12-20', timezone: 'America/Puerto_Rico', assignee: 'member-abcdef' },
    createdAt: '2026-12-10T12:00:00.000Z',
    createdBy: ACTOR,
    current: true,
    dueState: 'upcoming',
    needsReassignment: false,
    ...overrides,
  };
}

function input(overrides: Partial<HandoverInput>): HandoverInput {
  return {
    label: 'SYN-004',
    generatedAt: GENERATED,
    actor: ACTOR,
    evaluations: [evaluation],
    decisions: new Map<string, HandoverDecision>(),
    moreResults: false,
    followups: [],
    moreFollowups: false,
    words: HANDOVER_WORDS.en,
    ...overrides,
  };
}

describe('formatHandoverSummary (workflow #13 full panel)', () => {
  it('quotes the current result, its current decision and note, the verified basis, and the latest follow-up outcome', () => {
    const entry = makeEntry({});
    const text = formatHandoverSummary(
      input({
        decisions: new Map([
          [result.id, { kind: 'loaded', history: makeHistory([entry], entry.id), note: { status: 'ready', body: 'Discussed with prescriber.', redacted: false } }],
        ]),
        followups: [makeFollowup({})],
      }),
    );
    expect(text).toBe(
      [
        'Patient summary for handover — SYN-004',
        'Synthetic data only. Clinical use not approved.',
        `Generated ${GENERATED.toLocaleString()} · Generated by Clinician TOR1`,
        '',
        'Current results',
        '- clopidogrel — Recommendation · CYP2C19: Poor Metabolizer',
        '  [Synthetic verbatim CPIC guidance for clopidogrel] · Strong',
        '  Source: cpic-clopidogrel v2022 — Table 2, Poor Metabolizer',
        '  Knowledge set ks-1 · Engine engine-1 · Report 33333333-3333-4333-8333-333333333333',
        '  Current decision: Accepted.',
        `  Recorded ${new Date(entry.createdAt).toLocaleString()} · You.`,
        '  Note: Discussed with prescriber.',
        '  PGx basis: clopidogrel — Recommendation. Genes: CYP2C19: Poor Metabolizer. Source: cpic-clopidogrel v2022 — Table 2, Poor Metabolizer. Knowledge: ks-1.',
        '',
        'Follow-up outcomes',
        '- clopidogrel — 2026-12-10 · Response: improved · Next follow-up: 2026-12-20 (America/Puerto_Rico) · Responsible clinician: Clinician CDEF',
        '',
        'Earlier evaluations are not included. Held results show no guidance. The what-if sandbox is not saved and is not included.',
        'Not approved for clinical use.',
        `Generated ${GENERATED.toLocaleString()}`,
      ].join('\n'),
    );
    expect(text).not.toContain('Second line stays out');
    expect(text).not.toMatch(BANNED_REASSURANCE);
  });

  it('held and no-guideline results show fixed words and no recommendation; decisions off reads as no decision recorded', () => {
    const held: EvaluationSummaryDto = {
      ...evaluation,
      disposition: 'held',
      results: [
        { ...result, id: '55555555-5555-4555-8555-555555555551', outcome: 'held', strength: null, citation: null, recommendationText: null },
        { ...result, id: '55555555-5555-4555-8555-555555555552', drug: 'drugz', genes: [], outcome: 'no-guideline', strength: null, citation: null, recommendationText: null },
      ],
    };
    const text = formatHandoverSummary(
      input({
        evaluations: [held],
        decisions: new Map([
          [held.results[0]!.id, { kind: 'off' }],
          [held.results[1]!.id, { kind: 'off' }],
        ]),
        followups: [makeFollowup({ action: 'schedule', assessment: null })],
        moreResults: true,
        moreFollowups: true,
      }),
    );
    expect(text).toContain('- clopidogrel — On hold: needs review · CYP2C19: Poor Metabolizer');
    expect(text).toContain('- drugz — No guideline for this drug');
    expect(text).toContain('  No guidance — do not infer');
    expect(text).not.toContain('Synthetic verbatim');
    expect(text.match(/No decision recorded\./g)).toHaveLength(2);
    expect(text).toContain('- clopidogrel — scheduled, no outcome documented · Next follow-up: 2026-12-20 (America/Puerto_Rico) · Responsible clinician: Clinician CDEF');
    expect(text).toContain('More results exist — this summary covers the first page.');
    expect(text).toContain('More follow-ups exist — this summary covers the first page.');
  });

  it('a withdrawn decision never appears, superseded evaluations are excluded, a failed history is named, and a thread shows its latest entry once', () => {
    const decision = makeEntry({});
    const withdrawal = makeEntry({ id: '99999999-9999-4999-8999-999999999999', entryKind: 'entered-in-error', previousEntryId: decision.id, response: null, note: null });
    const superseded: EvaluationSummaryDto = {
      ...evaluation,
      id: '66666666-6666-4666-8666-666666666667',
      state: 'superseded',
      current: false,
      results: [{ ...result, id: '55555555-5555-4555-8555-555555555553', drug: 'olddrug' }],
    };
    const older = makeFollowup({ version: 1 });
    const latest = makeFollowup({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab',
      version: 2,
      action: 'amend',
      assessment: { date: '2026-12-11', timezone: 'America/Puerto_Rico', response: 'unchanged', symptoms: 'reported', adherence: 'taking-reported', source: 'patient-reported' },
      next: null,
    });
    const withdrawnText = formatHandoverSummary(
      input({
        evaluations: [evaluation, superseded],
        decisions: new Map([[result.id, { kind: 'loaded', history: makeHistory([decision, withdrawal], withdrawal.id), note: { status: 'none' } }]]),
        followups: [older, latest],
      }),
    );
    expect(withdrawnText).toContain('No decision recorded.');
    expect(withdrawnText).not.toContain('Current decision:');
    expect(withdrawnText).not.toContain('olddrug');
    expect(withdrawnText.match(/^- clopidogrel — /gm)).toHaveLength(2);
    expect(withdrawnText).toContain('- clopidogrel — 2026-12-11 · Response: unchanged');
    expect(withdrawnText).not.toContain('Response: improved');

    const failedText = formatHandoverSummary(input({ decisions: new Map([[result.id, { kind: 'failed' }]]) }));
    expect(failedText).toContain('Current decision could not be loaded.');
    expect(failedText).toContain('No follow-ups recorded yet.');
  });
});
