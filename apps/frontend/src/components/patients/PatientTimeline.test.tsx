import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { when } from '@/lib/formatWhen';
import type { DemographicsRead } from '@/lib/patientDemographics';
import type { PatientDto } from '@telesphoros/shared-types';
import { PatientTimeline } from './PatientTimeline';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth, SessionEndedError: class SessionEndedError extends Error {} }));

const PATIENT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const REPORT_ID = '11111111-1111-4111-8111-111111111111';
const EVALUATION_ID = '66666666-6666-4666-8666-666666666666';
const RESULT_ID = '55555555-5555-4555-8555-555555555555';
const THREAD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ENTRY_ID = '88888888-8888-4888-8888-888888888888';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const patient = { id: PATIENT_ID, label: 'SYN-004', createdAt: '2026-10-28T12:00:00.000Z', updatedAt: '2026-10-28T12:00:00.000Z', mergedInto: null } as unknown as PatientDto;
const read = {
  kind: 'found',
  value: {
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
  },
} as unknown as DemographicsRead;
const evaluation = {
  id: EVALUATION_ID,
  reportId: REPORT_ID,
  patientId: PATIENT_ID,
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
      id: RESULT_ID,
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
  ],
  geneStates: [],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'set', loadedNow: 'set', status: 'same' } },
  actionable: false,
  createdAt: '2026-11-04T00:00:00.000Z',
};
const decisionEntry = {
  id: '77777777-7777-4777-8777-777777777777',
  resultId: RESULT_ID,
  evaluationId: EVALUATION_ID,
  patientId: PATIENT_ID,
  entryKind: 'decision',
  previousEntryId: null,
  response: 'accepted',
  detailCodes: [],
  reviewBy: null,
  vocabularyVersion: 'cdr-v1',
  eligibilityPolicy: 'cdr-eligibility-v1',
  note: null,
  occurredAt: '2026-11-05T00:00:00.000Z',
  occurredAtSource: 'recorded',
  createdAt: '2026-11-05T00:00:00.000Z',
  createdBy: 'person-1',
  authorRoles: ['clinician'],
};
const history = {
  resultId: RESULT_ID,
  evaluationId: EVALUATION_ID,
  patientId: PATIENT_ID,
  basis: ['active'],
  headEntryId: decisionEntry.id,
  currentDecisionId: decisionEntry.id,
  entries: [decisionEntry],
  clinicalUse: 'not-approved',
  actionable: false,
};
const followupVersion = (version: number, action: string, response: string, date: string, createdAt: string) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${version}`,
  threadId: THREAD_ID,
  patientId: PATIENT_ID,
  patientLabel: 'SYN-004',
  medicationId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  medicationName: 'hydralazine',
  decisionId: null,
  version,
  action,
  assessment: { date, timezone: 'America/Puerto_Rico', response, symptoms: 'reported', adherence: 'taking-reported', source: 'clinician-assessed' },
  note: 'Synthetic note.',
  noteRedacted: false,
  next: null,
  createdAt,
  createdBy: 'person-1',
  current: version === 2,
  dueState: 'closed',
  needsReassignment: false,
});
const followupList = (items: unknown[]) => ({ currentActor: 'person-1', items, page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
const medicationVersion = (version: number, current: boolean, createdAt: string) => ({
  id: ENTRY_ID,
  entryId: ENTRY_ID,
  patientId: PATIENT_ID,
  version,
  current,
  rxcui: '5470',
  listVersion: 'b'.repeat(64),
  status: 'active',
  startMonth: '2026-01',
  stopMonth: null,
  source: 'clinician-entered',
  name: 'hydralazine',
  createdAt,
  createdBy: 'person-1',
});
const report = (id: string, createdAt: string) => ({
  id,
  patientId: PATIENT_ID,
  type: 'structured',
  filename: 'report.json',
  sizeBytes: 1,
  status: 'processed',
  fileUploaded: true,
  contentType: 'application/json',
  sha256: null,
  createdAt,
  updatedAt: createdAt,
});
const link = {
  reportId: REPORT_ID,
  patientId: PATIENT_ID,
  state: 'verified',
  decision: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', decision: 'verified', method: 'person-confirmed', basisCode: null, createdAt: '2026-11-03T12:00:00.000Z' },
  staleDecision: false,
};

function show(entry = '/') {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <PatientTimeline patient={patient} read={read} />
    </MemoryRouter>,
  );
}
async function openSection() {
  const section = await screen.findByRole('region', { name: 'Timeline' });
  return within(section);
}

beforeEach(() => {
  auth.roles = ['clinician'];
  auth.apiFetch.mockReset();
  auth.apiFetch.mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/clinician-decisions')) return json(history);
    if (url.includes('/api/v1/evaluations')) return json({ data: [evaluation], meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 } });
    if (url.includes('/patient-link')) return json(link);
    if (url.includes('/api/v1/reports')) return json({ data: [report(REPORT_ID, '2026-11-03T00:00:00.000Z')], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } });
    if (url.includes('/followups')) {
      const first = followupVersion(1, 'document', 'improved', '2026-11-05', '2026-11-05T00:00:00.000Z');
      const second = followupVersion(2, 'amend', 'unchanged', '2026-11-06', '2026-11-06T12:00:00.000Z');
      return json(followupList(url.includes('threadId=') ? [first, second] : [second]));
    }
    if (url.includes('/medications'))
      return json({ items: url.includes('version=') ? [medicationVersion(1, false, '2026-11-01T12:00:00.000Z')] : [medicationVersion(2, true, '2026-11-02T12:00:00.000Z')] });
    throw new Error(`unexpected timeline read: ${url}`);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('the patient timeline section (workflow item #11)', () => {
  it('shows one row per recorded event, newest first, each linking to its section', async () => {
    show();
    const section = await openSection();
    expect(await section.findByText(`Patient added · ${when('2026-10-28T12:00:00.000Z')}`)).toBeVisible();
    expect(section.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      `Follow-up corrected · Response: unchanged · 2026-11-06 · Recorded ${when('2026-11-06T12:00:00.000Z')}`,
      `Decision recorded: Accepted · ${when('2026-11-05T00:00:00.000Z')}`,
      `Follow-up documented · Response: improved · 2026-11-05 · Recorded ${when('2026-11-05T00:00:00.000Z')}`,
      `Evaluation recorded · evaluated · Knowledge set ${'a'.repeat(64)} · ${when('2026-11-04T00:00:00.000Z')}`,
      `Report confirmed as this patient's · ${when('2026-11-03T12:00:00.000Z')}`,
      `Report attached: structured · ${when('2026-11-03T00:00:00.000Z')}`,
      `Medication corrected · hydrALAZINE · ${when('2026-11-02T12:00:00.000Z')}`,
      `Medication added · hydrALAZINE · ${when('2026-11-01T12:00:00.000Z')}`,
      `Demographics recorded · Version 2 · ${when('2026-10-31T12:00:00.000Z')}`,
      `Demographics recorded · Version 1 · ${when('2026-10-30T12:00:00.000Z')}`,
      `Patient added · ${when('2026-10-28T12:00:00.000Z')}`,
    ]);
    expect(section.getByRole('link', { name: `Decision recorded: Accepted · ${when('2026-11-05T00:00:00.000Z')}` })).toHaveAttribute('href', `/?result=${RESULT_ID}`);
    expect(section.getByRole('link', { name: `Follow-up corrected · Response: unchanged · 2026-11-06 · Recorded ${when('2026-11-06T12:00:00.000Z')}` })).toHaveAttribute(
      'href',
      `/?followup=${THREAD_ID}#followups`,
    );
    expect(section.getByRole('link', { name: `Report attached: structured · ${when('2026-11-03T00:00:00.000Z')}` })).toHaveAttribute('href', '/reports');
    expect(section.getByRole('link', { name: `Medication added · hydrALAZINE · ${when('2026-11-01T12:00:00.000Z')}` })).toHaveAttribute('href', '/#medications-heading');
    // The report link is read through the existing patient-link route, not a new endpoint.
    expect(auth.apiFetch.mock.calls.some(([url]) => String(url) === `/api/v1/reports/${REPORT_ID}/patient-link`)).toBe(true);
    // The time of the last read, in the results list's own pattern.
    expect(section.getByText(/^Updated \d{1,2}:\d{2}/)).toBeVisible();
  });

  it('switches views with the keyboard, opens source links and keeps the original list without a second load', async () => {
    const user = userEvent.setup();
    show();
    const section = await openSection();
    const before = await section.findByRole('list');
    const rows = before.textContent;
    const reads = auth.apiFetch.mock.calls.length;
    const visual = section.getByRole('button', { name: 'Visual' });
    visual.focus();
    await user.keyboard('{Enter}');
    expect(visual).toHaveAttribute('aria-pressed', 'true');
    expect(section.getByRole('link', { name: /Follow-up corrected/ })).toHaveAttribute('href', `/?followup=${THREAD_ID}#followups`);
    const decision = section.getByRole('button', { name: /Decision recorded: Accepted/ });
    decision.focus();
    await user.keyboard(' ');
    expect(decision).toHaveAttribute('aria-pressed', 'true');
    expect(section.getByRole('link', { name: /Decision recorded: Accepted/ })).toHaveAttribute('href', `/?result=${RESULT_ID}`);
    await user.click(section.getByRole('button', { name: 'Earlier dates' }));
    expect(section.getByRole('button', { name: 'Later dates' })).toBeEnabled();
    await user.click(section.getByRole('button', { name: 'List' }));
    expect(section.getByRole('list').textContent).toBe(rows);
    expect(auth.apiFetch).toHaveBeenCalledTimes(reads);
  });

  it('does not request or advertise restricted follow-ups for a reader', async () => {
    auth.roles = ['reader'];
    show();
    const section = await openSection();
    await section.findByRole('list');
    expect(auth.apiFetch.mock.calls.some(([url]) => String(url).includes('/followups'))).toBe(false);
    await userEvent.click(section.getByRole('button', { name: 'Visual' }));
    expect(section.queryByText('Follow-ups')).not.toBeInTheDocument();
    expect(section.queryByRole('alert')).not.toBeInTheDocument();
    expect(section.getByText('Medications')).toBeVisible();
  });

  it('filters loaded recording days without implying an empty chart or losing the list', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    show();
    const section = await openSection();
    await userEvent.click(await section.findByRole('button', { name: 'Visual' }));
    await userEvent.click(section.getByRole('button', { name: '30 days' }));
    expect(section.getByText('No loaded events in this period.')).toBeVisible();
    await userEvent.click(section.getByRole('button', { name: '90 days' }));
    expect(section.getByRole('link', { name: /Follow-up corrected/ })).toBeVisible();
    await userEvent.click(section.getByRole('button', { name: 'List' }));
    expect(section.getAllByRole('listitem')).toHaveLength(11);
  });

  it('keeps every same-day source, partial history and current holds visible across date windows', async () => {
    auth.roles = ['reviewer'];
    const normal = auth.apiFetch.getMockImplementation()!;
    const stamp = '2026-11-10T12:00:00.000Z';
    const held = {
      ...evaluation,
      disposition: 'held',
      holdCode: 'gene-absent',
      hold: { message: 'A needed gene result is missing.', reviewerAction: 'Ask the laboratory for it.' },
      results: [],
      createdAt: stamp,
    };
    auth.apiFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/evaluations')) return json({ data: [held], meta: { page: 1, pageSize: 10, total: 11, totalPages: 2 } });
      if (url.includes('/api/v1/reports') && !url.includes('patient-link'))
        return json({ data: [report(REPORT_ID, stamp)], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } });
      return normal(input);
    });
    show();
    const section = await openSection();
    await userEvent.click(await section.findByRole('button', { name: 'Visual' }));
    expect(section.getByRole('button', { name: /^2 events/ })).toHaveAttribute('aria-pressed', 'true');
    expect(section.getByRole('link', { name: /Report attached/ })).toHaveAttribute('href', '/reports');
    expect(section.getByRole('link', { name: /Evaluation recorded/ })).toHaveAttribute('href', '/#patient-results');
    await userEvent.click(section.getByRole('button', { name: 'Earlier dates' }));
    expect(section.getByText('A needed gene result is missing.')).toBeVisible();
    expect(section.getByText('Timeline: only the first page of stored results is shown.')).toBeVisible();
    expect(auth.apiFetch.mock.calls.some(([url]) => String(url).includes('/followups'))).toBe(true);
  });

  it('keeps failure and retry visible while exploring dates', async () => {
    const normal = auth.apiFetch.getMockImplementation()!;
    auth.apiFetch.mockImplementation(async (input) => (String(input).includes('/api/v1/evaluations') ? json({}, 500) : normal(input)));
    show();
    const section = await openSection();
    await userEvent.click(await section.findByRole('button', { name: 'Visual' }));
    expect(section.getByRole('alert')).toHaveTextContent('Timeline: stored results could not be loaded.');
    auth.apiFetch.mockImplementation(normal);
    await userEvent.click(section.getByRole('button', { name: 'Retry timeline' }));
    expect(await section.findByRole('button', { name: 'Visual' })).toHaveAttribute('aria-pressed', 'true');
    expect(section.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names a failed source and still shows the events it could read', async () => {
    auth.apiFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/evaluations')) return new Response('{}', { status: 500 });
      if (url.includes('/clinician-decisions')) return json(history);
      if (url.includes('/patient-link')) return json(link);
      if (url.includes('/api/v1/reports')) return json({ data: [report(REPORT_ID, '2026-11-03T00:00:00.000Z')], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } });
      if (url.includes('/followups')) return json(followupList([]));
      if (url.includes('/medications')) return json({ items: [] });
      throw new Error(`unexpected timeline read: ${url}`);
    });
    show();
    const section = await openSection();
    expect(await section.findByText('Timeline: stored results could not be loaded.')).toBeVisible();
    expect(section.getByText(`Patient added · ${when('2026-10-28T12:00:00.000Z')}`)).toBeVisible();
    expect(section.getByText(`Report attached: structured · ${when('2026-11-03T00:00:00.000Z')}`)).toBeVisible();
    expect(section.queryByText(/Evaluation recorded/)).not.toBeInTheDocument();
    expect(section.getByRole('button', { name: 'Retry timeline' })).toBeVisible();
  });

  describe('when the report-link reads answer an error', () => {
    const answerLinks = (status: number, code: string) => {
      const others = auth.apiFetch.getMockImplementation()!;
      auth.apiFetch.mockImplementation(async (input) => (String(input).includes('/patient-link') ? json({ error: { code, message: 'x' } }, status) : others(input)));
    };

    it('says nothing about the links while the pipeline is switched off, and keeps the other events', async () => {
      answerLinks(503, 'PIPELINE_DISABLED');
      show();
      const section = await openSection();
      expect(await section.findByText(`Report attached: structured · ${when('2026-11-03T00:00:00.000Z')}`)).toBeVisible();
      expect(auth.apiFetch.mock.calls.some(([url]) => String(url).includes('/patient-link'))).toBe(true);
      expect(section.queryByText(/Report confirmed/)).not.toBeInTheDocument();
      expect(section.queryByRole('alert')).not.toBeInTheDocument();
      expect(section.queryByRole('button', { name: 'Retry timeline' })).not.toBeInTheDocument();
    });

    it.each([
      [503, 'SERVICE_UNAVAILABLE'],
      [500, 'PIPELINE_DISABLED'],
      [500, 'INTERNAL_ERROR'],
    ])('still names the links as failed on %i %s', async (status, code) => {
      answerLinks(status, code);
      show();
      const section = await openSection();
      expect(await section.findByRole('alert')).toHaveTextContent('Timeline: report links could not be loaded.');
      expect(section.getByRole('button', { name: 'Retry timeline' })).toBeVisible();
    });
  });

  it('pages twenty events at a time', async () => {
    const reports = Array.from({ length: 11 }, (_, index) =>
      report(`11111111-1111-4111-8111-1111111111${String(index).padStart(2, '0')}`, `2026-11-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`),
    );
    auth.apiFetch.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/evaluations')) return json({ data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
      if (url.includes('/patient-link')) return json({ ...link, reportId: url.split('/reports/')[1]!.split('/')[0]! });
      if (url.includes('/api/v1/reports')) return json({ data: reports, meta: { page: 1, pageSize: 20, total: reports.length, totalPages: 1 } });
      if (url.includes('/followups')) return json(followupList([]));
      if (url.includes('/medications')) return json({ items: [] });
      throw new Error(`unexpected timeline read: ${url}`);
    });
    show();
    const section = await openSection();
    await waitFor(() => expect(section.getAllByRole('listitem')).toHaveLength(20));
    await userEvent.click(section.getByRole('button', { name: 'More events' }));
    expect(section.getAllByRole('listitem')).toHaveLength(25); // 11 reports + 11 link rows + patient-added + 2 demographics versions
    expect(section.queryByRole('button', { name: 'More events' })).not.toBeInTheDocument();
    expect(section.getByText(`Patient added · ${when('2026-10-28T12:00:00.000Z')}`)).toBeVisible();
  });

  it('does not re-read the history of the follow-up the page already shows as selected', async () => {
    show(`/?followup=${THREAD_ID}`);
    const section = await openSection();
    // The thread's latest version still shows, from the list item; only its earlier versions are missing, and those are one click away
    // in the Selected follow-up section, which already read this thread's history.
    expect(await section.findByText(`Follow-up corrected · Response: unchanged · 2026-11-06 · Recorded ${when('2026-11-06T12:00:00.000Z')}`)).toBeVisible();
    expect(section.queryByText(/Follow-up documented/)).not.toBeInTheDocument();
    expect(auth.apiFetch.mock.calls.some(([url]) => String(url).includes('threadId='))).toBe(false);
  });

  it('in the synthetic staging reads decision history too, where decisions document intent only', async () => {
    vi.stubEnv('VITE_SYNTHETIC_ASSESSMENT', 'true');
    show();
    const section = await openSection();
    expect(await section.findByText(`Patient added · ${when('2026-10-28T12:00:00.000Z')}`)).toBeVisible();
    expect(section.getByText(/Decision recorded/)).toBeVisible();
    expect(auth.apiFetch.mock.calls.some(([url]) => String(url).includes('/clinician-decisions'))).toBe(true);
  });
});
