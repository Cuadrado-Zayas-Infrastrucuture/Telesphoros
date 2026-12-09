import { describe, expect, it } from 'vitest';
import type {
  ClinicianDecisionHistoryDto,
  EvaluationSummaryDto,
  FollowupDto,
  FollowupList,
  Paginated,
  PatientDto,
  PatientLinkDto,
  PatientMedicationDto,
  ReportDto,
} from '@telesphoros/shared-types';
import { when } from './formatWhen';
import { buildTimeline, pageTimeline, TIMELINE_PAGE_SIZE, type TimelineInput } from './patientTimeline';
import { TIMELINE_WORDS } from './words/patient';
import type { DemographicsRead } from './patientDemographics';

const words = TIMELINE_WORDS.en;
const PATIENT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REPORT_ID = '11111111-1111-4111-8111-111111111111';
const EVALUATION_ID = '66666666-6666-4666-8666-666666666666';
const RESULT_ID = '55555555-5555-4555-8555-555555555555';
const THREAD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ENTRY_ID = '88888888-8888-4888-8888-888888888888';

const patient = { id: PATIENT_ID, label: 'SYN-004', createdAt: '2026-10-28T12:00:00.000Z', updatedAt: '2026-10-28T12:00:00.000Z', mergedInto: null } as unknown as PatientDto;
const demographicsValue = {
  patientId: PATIENT_ID,
  version: 2,
  current: true,
  givenName: 'Zzyzx-Needle',
  familyName: 'Núñez-Testcase',
  dateOfBirth: '1980-02-29',
  sex: 'female',
  birthYear: 1980,
  ageYears: 46,
  ethnicity: ['asian'],
  createdAt: '2026-10-31T12:00:00.000Z',
  createdBy: 'person-1',
  versions: [
    { version: 1, createdAt: '2026-10-30T12:00:00.000Z', createdBy: 'person-1', sex: null, birthYear: 1980, ethnicity: null },
    { version: 2, createdAt: '2026-10-31T12:00:00.000Z', createdBy: 'person-1', sex: 'female', birthYear: 1980, ethnicity: ['asian'] },
  ],
};
const demographics = {
  kind: 'found',
  value: demographicsValue,
} as unknown as DemographicsRead;

const report = (createdAt: string, type = 'structured', id = REPORT_ID) =>
  ({
    id,
    patientId: PATIENT_ID,
    type,
    filename: 'report.json',
    sizeBytes: 1,
    status: 'processed',
    fileUploaded: true,
    contentType: 'application/json',
    sha256: null,
    createdAt,
    updatedAt: createdAt,
  }) as unknown as ReportDto;
const link = (overrides: Partial<PatientLinkDto> = {}) =>
  ({
    reportId: REPORT_ID,
    patientId: PATIENT_ID,
    state: 'verified',
    decision: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      decision: 'verified',
      method: 'person-confirmed',
      basisCode: 'identifier-match',
      createdAt: '2026-11-03T12:00:00.000Z',
    },
    staleDecision: false,
    ...overrides,
  }) as unknown as PatientLinkDto;
const evaluation = (createdAt: string, overrides: Partial<EvaluationSummaryDto> = {}) =>
  ({
    id: EVALUATION_ID,
    reportId: REPORT_ID,
    patientId: PATIENT_ID,
    disposition: 'evaluated',
    holdCode: null,
    hold: null,
    knowledgeSetId: 'a'.repeat(64),
    engineVersion: 'sha256-abcdef012345',
    state: 'active',
    results: [{ id: RESULT_ID, ordinal: 0, drug: 'drugz', genes: ['GENEA'], outcome: 'shown' }],
    createdAt,
    ...overrides,
  }) as unknown as EvaluationSummaryDto;
const heldEvaluation = (createdAt: string) =>
  evaluation(createdAt, {
    disposition: 'held',
    holdCode: 'gene-absent',
    hold: { message: 'A needed gene result is missing.', reviewerAction: 'Ask the laboratory for it.' },
    results: [],
  });
const decisionEntry = (overrides: Record<string, unknown> = {}) =>
  ({
    id: '77777777-7777-4777-8777-777777777777',
    resultId: RESULT_ID,
    evaluationId: EVALUATION_ID,
    patientId: PATIENT_ID,
    entryKind: 'decision',
    previousEntryId: null,
    response: 'accepted',
    detailCodes: [],
    reviewBy: null,
    occurredAt: '2026-11-05T00:00:00.000Z',
    occurredAtSource: 'recorded',
    createdAt: '2026-11-05T00:00:00.000Z',
    createdBy: 'person-1',
    ...overrides,
  }) as unknown as ClinicianDecisionHistoryDto['entries'][number];
const history = (entries: ReturnType<typeof decisionEntry>[]) =>
  ({
    resultId: RESULT_ID,
    evaluationId: EVALUATION_ID,
    patientId: PATIENT_ID,
    basis: ['active'],
    headEntryId: null,
    currentDecisionId: null,
    entries,
    clinicalUse: 'not-approved',
    actionable: false,
  }) as unknown as ClinicianDecisionHistoryDto;
const followup = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    threadId: THREAD_ID,
    patientId: PATIENT_ID,
    patientLabel: 'SYN-004',
    medicationId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    medicationName: 'hydralazine',
    decisionId: null,
    version: 1,
    action: 'document',
    assessment: { date: '2026-11-05', timezone: 'America/Puerto_Rico', response: 'improved', symptoms: 'reported', adherence: 'taking-reported', source: 'clinician-assessed' },
    note: 'Synthetic note.',
    noteRedacted: false,
    next: null,
    createdAt: '2026-11-05T00:00:00.000Z',
    createdBy: 'person-1',
    current: true,
    dueState: 'closed',
    needsReassignment: false,
    ...overrides,
  }) as unknown as FollowupDto;
const followups = (items: FollowupDto[], hasMore = false) =>
  ({ currentActor: 'person-1', items, page: 1, hasMore, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } }) as unknown as FollowupList;
const medication = (overrides: Record<string, unknown> = {}) =>
  ({
    id: ENTRY_ID,
    entryId: ENTRY_ID,
    patientId: PATIENT_ID,
    version: 1,
    current: true,
    rxcui: '5470',
    listVersion: 'b'.repeat(64),
    status: 'active',
    startMonth: '2026-01',
    stopMonth: null,
    source: 'clinician-entered',
    name: 'hydralazine',
    createdAt: '2026-11-01T12:00:00.000Z',
    createdBy: 'person-1',
    ...overrides,
  }) as unknown as PatientMedicationDto;
const reportsPage = (data: ReportDto[]) => ({ data, meta: { page: 1, pageSize: 20, total: data.length, totalPages: 1 } }) as unknown as Paginated<ReportDto>;
const evaluationsPage = (data: EvaluationSummaryDto[]) =>
  ({ data, meta: { page: 1, pageSize: 10, total: data.length, totalPages: 1 } }) as unknown as Paginated<EvaluationSummaryDto>;

function input(overrides: Partial<TimelineInput> = {}): TimelineInput {
  return {
    patient,
    demographics,
    reports: null,
    links: [],
    evaluations: null,
    decisions: [],
    followups: null,
    followupHistories: [],
    medications: null,
    medicationVersions: [],
    failures: [],
    partials: [],
    capped: [],
    decisionsOff: false,
    ...overrides,
  };
}

describe('the patient timeline assembly (workflow item #11)', () => {
  it('always has the patient-added row, with no link: the entry is the page itself', () => {
    const built = buildTimeline(input({ demographics: { kind: 'none' } as unknown as DemographicsRead }), words);
    expect(built.events).toHaveLength(1);
    expect(built.events[0]).toMatchObject({ kind: 'patient-added', text: `Patient added · ${when('2026-10-28T12:00:00.000Z')}`, href: null });
  });

  it('orders newest first, across sources', () => {
    const built = buildTimeline(
      input({
        reports: reportsPage([report('2026-11-03T00:00:00.000Z')]),
        evaluations: evaluationsPage([evaluation('2026-11-04T00:00:00.000Z')]),
        medications: [medication()],
      }),
      words,
    );
    expect(built.events.map((event) => event.kind)).toEqual(['evaluation-recorded', 'report-attached', 'medication', 'demographics', 'demographics', 'patient-added']);
  });

  it('breaks ties in a fixed order, patient-added first', () => {
    const at = '2026-11-05T00:00:00.000Z';
    const built = buildTimeline(
      input({
        patient: { ...patient, createdAt: at },
        reports: reportsPage([report(at)]),
        links: [link({ decision: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', decision: 'verified', method: 'person-confirmed', basisCode: null, createdAt: at } })],
        evaluations: evaluationsPage([evaluation(at)]),
        decisions: [history([decisionEntry({ createdAt: at })])],
        followups: followups([followup({ createdAt: at })]),
        followupHistories: [followup({ createdAt: at })],
        medications: [medication({ createdAt: at })],
        medicationVersions: [],
        demographics: {
          kind: 'found',
          value: { ...demographicsValue, versions: [{ version: 1, createdAt: at, createdBy: 'person-1', sex: null, birthYear: 1980, ethnicity: null }] },
        } as unknown as DemographicsRead,
      }),
      words,
    );
    expect(built.events.map((event) => event.kind)).toEqual([
      'patient-added',
      'report-attached',
      'report-link-verified',
      'evaluation-recorded',
      'decision',
      'follow-up',
      'medication',
      'demographics',
    ]);
  });

  it('words a report row from its stored type and createdAt: the list carries no uploader', () => {
    const built = buildTimeline(input({ reports: reportsPage([report('2026-11-03T00:00:00.000Z', 'lab-pdf')]) }), words);
    const row = built.events.find((event) => event.kind === 'report-attached');
    expect(row?.text).toBe(`Report attached: lab-pdf · ${when('2026-11-03T00:00:00.000Z')}`);
    expect(row?.href).toBe('/reports');
  });

  it('words an evaluation row with its disposition and knowledge set, and a held one with its hold message', () => {
    const built = buildTimeline(input({ evaluations: evaluationsPage([evaluation('2026-11-04T00:00:00.000Z'), heldEvaluation('2026-11-04T12:00:00.000Z')]) }), words);
    const rows = built.events.filter((event) => event.kind === 'evaluation-recorded');
    expect(rows[0]?.text).toBe(`Evaluation recorded · held · Knowledge set ${'a'.repeat(64)} · Held: A needed gene result is missing. · ${when('2026-11-04T12:00:00.000Z')}`);
    expect(rows[1]?.text).toBe(`Evaluation recorded · evaluated · Knowledge set ${'a'.repeat(64)} · ${when('2026-11-04T00:00:00.000Z')}`);
    expect(rows[1]?.href).toBe(`?result=${RESULT_ID}`);
    expect(rows[1]?.showResults).toBe(true);
    expect(rows[0]?.href).toBe('#patient-results');
  });

  it('words decision rows from their response labels and reason codes, and a withdrawal without either', () => {
    const built = buildTimeline(
      input({
        decisions: [
          history([
            decisionEntry({ id: '77777777-7777-4777-8777-777777777771', response: 'deferred', detailCodes: ['information-needed'], createdAt: '2026-11-05T00:00:00.000Z' }),
            decisionEntry({
              id: '77777777-7777-4777-8777-777777777772',
              entryKind: 'amendment',
              previousEntryId: '77777777-7777-4777-8777-777777777771',
              response: 'modified',
              detailCodes: ['change-dose'],
              createdAt: '2026-11-06T00:00:00.000Z',
            }),
            decisionEntry({
              id: '77777777-7777-4777-8777-777777777773',
              entryKind: 'entered-in-error',
              previousEntryId: '77777777-7777-4777-8777-777777777772',
              response: null,
              detailCodes: [],
              createdAt: '2026-11-07T00:00:00.000Z',
            }),
          ]),
        ],
      }),
      words,
    );
    const rows = built.events.filter((event) => event.kind === 'decision');
    expect(rows.map((row) => row.text)).toEqual([
      `Entry withdrawn · ${when('2026-11-07T00:00:00.000Z')}`,
      `Decision corrected: Modified · ${when('2026-11-06T00:00:00.000Z')}`,
      `Decision recorded: Deferred · Needs more information first · ${when('2026-11-05T00:00:00.000Z')}`,
    ]);
    expect(rows.every((row) => row.href === `?result=${RESULT_ID}`)).toBe(true);
  });

  it('orders decisions by createdAt, not occurredAt', () => {
    const built = buildTimeline(
      input({
        decisions: [
          history([
            decisionEntry({ id: '77777777-7777-4777-8777-777777777771', response: 'accepted', occurredAt: '2026-11-01T00:00:00.000Z', createdAt: '2026-11-06T00:00:00.000Z' }),
            decisionEntry({
              id: '77777777-7777-4777-8777-777777777772',
              response: 'rejected',
              detailCodes: ['not-applicable'],
              occurredAt: '2026-11-07T00:00:00.000Z',
              createdAt: '2026-11-05T00:00:00.000Z',
            }),
          ]),
        ],
      }),
      words,
    );
    const rows = built.events.filter((event) => event.kind === 'decision');
    expect(rows[0]?.text).toContain('Decision recorded: Accepted');
    expect(rows[1]?.text).toContain('Decision recorded: Rejected');
  });

  it('leaves out a decision without a response rather than inventing one', () => {
    const built = buildTimeline(input({ decisions: [history([decisionEntry({ response: null })])] }), words);
    expect(built.events.filter((event) => event.kind === 'decision')).toHaveLength(0);
  });

  it('words every follow-up version as its own row, including an amend the spec table omits', () => {
    const first = followup({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', version: 1, action: 'document', createdAt: '2026-11-05T00:00:00.000Z' });
    const second = followup({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      version: 2,
      action: 'amend',
      assessment: { date: '2026-11-06', timezone: 'America/Puerto_Rico', response: 'unchanged', symptoms: 'reported', adherence: 'taking-reported', source: 'clinician-assessed' },
      createdAt: '2026-11-06T00:00:00.000Z',
    });
    const built = buildTimeline(input({ followups: followups([second]), followupHistories: [first, second] }), words);
    const rows = built.events.filter((event) => event.kind === 'follow-up');
    expect(rows.map((row) => row.text)).toEqual([
      `Follow-up corrected · Response: unchanged · 2026-11-06 · Recorded ${when('2026-11-06T00:00:00.000Z')}`,
      `Follow-up documented · Response: improved · 2026-11-05 · Recorded ${when('2026-11-05T00:00:00.000Z')}`,
    ]);
    expect(rows.every((row) => row.href === `?followup=${THREAD_ID}#followups`)).toBe(true);
  });

  it('words schedule, reschedule and dismiss rows with the next date where one exists', () => {
    const scheduled = followup({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      action: 'schedule',
      assessment: null,
      next: { date: '2026-11-20', timezone: 'America/Puerto_Rico', assignee: 'person-1' },
      createdAt: '2026-11-05T00:00:00.000Z',
    });
    const dismissed = followup({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', action: 'dismiss', assessment: null, next: null, createdAt: '2026-11-06T00:00:00.000Z' });
    const built = buildTimeline(input({ followupHistories: [scheduled, dismissed] }), words);
    const rows = built.events.filter((event) => event.kind === 'follow-up');
    expect(rows.map((row) => row.text)).toEqual([
      `Follow-up dismissed · Recorded ${when('2026-11-06T00:00:00.000Z')}`,
      `Follow-up scheduled · Next follow-up: 2026-11-20 (America/Puerto_Rico) · Recorded ${when('2026-11-05T00:00:00.000Z')}`,
    ]);
  });

  it('falls back to the list item for a thread whose history could not be read, without duplicating the current version', () => {
    const current = followup({ version: 2, action: 'document', createdAt: '2026-11-06T00:00:00.000Z' });
    const built = buildTimeline(input({ followups: followups([current]), followupHistories: [] }), words);
    expect(built.events.filter((event) => event.kind === 'follow-up')).toHaveLength(1);
    const withHistory = buildTimeline(
      input({
        followups: followups([current]),
        followupHistories: [followup({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', version: 1, createdAt: '2026-11-05T00:00:00.000Z' }), current],
      }),
      words,
    );
    expect(withHistory.events.filter((event) => event.kind === 'follow-up')).toHaveLength(2);
  });

  it('words medication versions added, corrected and stopped, de-duplicated by entry and version', () => {
    const current = medication({ version: 2, current: true, createdAt: '2026-11-02T00:00:00.000Z' });
    const earlier = medication({ id: '99999999-9999-4999-8999-999999999999', version: 1, current: false, createdAt: '2026-11-01T00:00:00.000Z' });
    const stopped = medication({
      entryId: '77777777-7777-4777-8777-777777777777',
      version: 2,
      current: true,
      status: 'stopped',
      name: 'codeine',
      createdAt: '2026-11-03T00:00:00.000Z',
    });
    const built = buildTimeline(input({ medications: [current, stopped], medicationVersions: [earlier, earlier] }), words);
    const rows = built.events.filter((event) => event.kind === 'medication');
    expect(rows.map((row) => row.text)).toEqual([
      `Medication stopped · codeine · ${when('2026-11-03T00:00:00.000Z')}`,
      `Medication corrected · hydrALAZINE · ${when('2026-11-02T00:00:00.000Z')}`,
      `Medication added · hydrALAZINE · ${when('2026-11-01T00:00:00.000Z')}`,
    ]);
    expect(rows.every((row) => row.href === '#medications-heading')).toBe(true);
  });

  it('words a demographics row per version', () => {
    const built = buildTimeline(input(), words);
    const rows = built.events.filter((event) => event.kind === 'demographics');
    expect(rows.map((row) => row.text)).toEqual([
      `Demographics recorded · Version 2 · ${when('2026-10-31T12:00:00.000Z')}`,
      `Demographics recorded · Version 1 · ${when('2026-10-30T12:00:00.000Z')}`,
    ]);
    expect(rows.every((row) => row.href === '#demographics-heading')).toBe(true);
  });

  it('makes a report-link row only when the link is verified for the file held now', () => {
    const cases: Array<[string, Partial<PatientLinkDto>, number]> = [
      ['verified, decided, current', {}, 1],
      ['unverified', { state: 'unverified' }, 0],
      [
        'rejected',
        {
          state: 'rejected',
          decision: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', decision: 'rejected', method: 'person-confirmed', basisCode: null, createdAt: '2026-11-03T12:00:00.000Z' },
        },
        0,
      ],
      ['stale decision', { staleDecision: true }, 0],
      ['no decision', { decision: null }, 0],
    ];
    for (const [, overrides, count] of cases) {
      const built = buildTimeline(input({ links: [link(overrides)] }), words);
      expect(built.events.filter((event) => event.kind === 'report-link-verified')).toHaveLength(count);
    }
  });

  it('names a failed source, and a partial list, in a line that cannot be mistaken for a section message', () => {
    const built = buildTimeline(input({ failures: ['evaluations', 'reports'], partials: ['followups', 'evaluations'], capped: ['decisions'] }), words);
    expect(built.failureLines).toEqual(['Timeline: stored results could not be loaded.', 'Timeline: reports could not be loaded.']);
    expect(built.partialLines).toEqual(['Timeline: only the first page of follow-ups is shown.', 'Timeline: only the first page of stored results is shown.']);
    expect(built.cappedLines).toEqual(['Timeline: decision history reads stopped at the limit, so some events are missing.']);
  });

  it('in the synthetic staging shows no decision events and says decisions are switched off', () => {
    const built = buildTimeline(input({ decisions: [history([decisionEntry()])], decisionsOff: true }), words);
    expect(built.decisionsOff).toBe(true);
    expect(built.events.filter((event) => event.kind === 'decision')).toHaveLength(0);
  });

  it('pages twenty events at a time', () => {
    expect(TIMELINE_PAGE_SIZE).toBe(20);
    const data = Array.from({ length: 25 }, (_, index) =>
      report(`2026-11-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`, 'structured', `11111111-1111-4111-8111-1111111111${String(index).padStart(2, '0')}`),
    );
    const built = buildTimeline(input({ reports: reportsPage(data), demographics: { kind: 'none' } as unknown as DemographicsRead }), words);
    expect(built.events).toHaveLength(26); // 25 reports plus the patient-added row
    expect(pageTimeline(built.events, 20)).toEqual({ shown: built.events.slice(0, 20), hasMore: true });
    expect(pageTimeline(built.events, 40)).toEqual({ shown: built.events, hasMore: false });
  });
});
