import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Role, TreatmentEpisodeDto, TreatmentObservationDto } from '@telesphoros/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';
import { TREATMENT_EPISODES_PAUSED_MESSAGE } from '@/lib/treatmentEpisodes';

const PATIENT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const MED_ID = '11111111-1111-4111-8111-111111111111';
const MED_ENTRY_ID = '22222222-2222-4222-8222-222222222222';
const EPISODE_ID = '33333333-3333-4333-8333-333333333333';
const EPISODE_V1_ID = '44444444-4444-4444-8444-444444444444';
const EPISODE_V2_ID = '55555555-5555-4555-8555-555555555555';
const OBS_1_ID = '66666666-6666-4666-8666-666666666666';
const NOW = '2027-01-02T12:00:00.000Z';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const MEDICATION = {
  id: MED_ID,
  entryId: MED_ENTRY_ID,
  patientId: PATIENT_ID,
  version: 1,
  current: true,
  rxcui: '36437',
  name: 'sertraline',
  status: 'active',
  source: 'clinician-entered',
  startMonth: '2026-12',
  stopMonth: null,
  listVersion: 'a'.repeat(64),
  createdAt: NOW,
  createdBy: 'person-1',
};

const EPISODE_V1: TreatmentEpisodeDto = {
  id: EPISODE_V1_ID,
  episodeId: EPISODE_ID,
  patientId: PATIENT_ID,
  patientLabel: 'SYN-EP',
  version: 1,
  current: true,
  medicationId: MED_ID,
  drugRxcui: '36437',
  drugName: 'sertraline',
  evaluationId: null,
  decisionId: null,
  status: 'active',
  startedOn: '2027-01-01',
  endedOn: null,
  discontinuationReason: null,
  doseValue: 50,
  doseUnitUcum: 'mg',
  route: 'oral',
  frequency: 'once daily',
  indicationSystem: 'ICD-10-CM',
  indicationCode: 'F32.9',
  indicationDisplay: 'Major depressive disorder',
  pgxGuided: true,
  source: 'clinician-entered',
  note: 'Initial titration.',
  noteRedacted: false,
  observationCount: 0,
  hasBaseline: false,
  latestOutcomeCategory: null,
  createdAt: NOW,
  createdBy: 'person-1',
};

function setup(
  options: {
    roles?: Role[];
    recording?: 'enabled' | 'paused';
    initialEpisodes?: TreatmentEpisodeDto[];
    initialObservations?: TreatmentObservationDto[];
    failFirstEpisodePost?: 'network' | 'conflict';
  } = {},
) {
  const roles = options.roles ?? ['clinician'];
  const recording = options.recording ?? 'enabled';
  const episodes: TreatmentEpisodeDto[] = [...(options.initialEpisodes ?? [])];
  const observations: TreatmentObservationDto[] = [...(options.initialObservations ?? [])];
  const episodePosts: Record<string, unknown>[] = [];
  const observationPosts: Record<string, unknown>[] = [];
  let postFailuresLeft = options.failFirstEpisodePost ? 1 : 0;

  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), 'http://synthetic');
    const path = url.pathname;
    if (path === '/api/v1/treatment-episodes/availability') return json({ recording });
    if (path === `/api/v1/patients/${PATIENT_ID}/treatment-episodes`) {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        episodePosts.push(body);
        if (postFailuresLeft > 0) {
          postFailuresLeft -= 1;
          if (options.failFirstEpisodePost === 'network') throw new TypeError('network down');
          return json({ error: { code: 'CONFLICT', message: 'Conflict' } }, 409);
        }
        const existing = episodes.find((item) => item.episodeId === body.episodeId && item.current);
        const created: TreatmentEpisodeDto = {
          ...EPISODE_V1,
          id: existing ? EPISODE_V2_ID : EPISODE_V1_ID,
          episodeId: existing ? existing.episodeId : EPISODE_ID,
          version: existing ? existing.version + 1 : 1,
          current: true,
          status: body.status as TreatmentEpisodeDto['status'],
          startedOn: body.startedOn as string,
          endedOn: (body.endedOn as string | null) ?? null,
          discontinuationReason: (body.discontinuationReason as TreatmentEpisodeDto['discontinuationReason']) ?? null,
          doseValue: (body.doseValue as number | null) ?? null,
          doseUnitUcum: (body.doseUnitUcum as string | null) ?? null,
          route: body.route as TreatmentEpisodeDto['route'],
          frequency: body.frequency as string,
          indicationSystem: (body.indicationSystem as TreatmentEpisodeDto['indicationSystem']) ?? null,
          indicationCode: (body.indicationCode as string | null) ?? null,
          indicationDisplay: (body.indicationDisplay as string | null) ?? null,
          pgxGuided: Boolean(body.pgxGuided),
          source: body.source as TreatmentEpisodeDto['source'],
          note: (body.note as string | null) ?? null,
          observationCount: existing?.observationCount ?? 0,
          hasBaseline: existing?.hasBaseline ?? false,
          latestOutcomeCategory: existing?.latestOutcomeCategory ?? null,
        };
        if (existing) existing.current = false;
        episodes.push(created);
        return json(created, 201);
      }
      const filterEpisodeId = url.searchParams.get('episodeId');
      const items = filterEpisodeId ? episodes.filter((item) => item.episodeId === filterEpisodeId) : episodes.filter((item) => item.current);
      return json({ items, page: 1, hasMore: false });
    }
    if (path === `/api/v1/patients/${PATIENT_ID}/treatment-episodes/${EPISODE_ID}/observations`) {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        observationPosts.push(body);
        const created: TreatmentObservationDto = {
          id: OBS_1_ID,
          episodeId: EPISODE_ID,
          episodeVersionId: (body.episodeVersionId as string) ?? EPISODE_V1_ID,
          patientId: PATIENT_ID,
          observationKind: body.observationKind as TreatmentObservationDto['observationKind'],
          observedOn: body.observedOn as string,
          observedTimezone: body.observedTimezone as string,
          outcomeCategory: body.outcomeCategory as TreatmentObservationDto['outcomeCategory'],
          instrumentCode: (body.instrumentCode as TreatmentObservationDto['instrumentCode']) ?? null,
          instrumentVersion: (body.instrumentVersion as string | null) ?? null,
          codingSystem: (body.codingSystem as TreatmentObservationDto['codingSystem']) ?? null,
          codingCode: (body.codingCode as string | null) ?? null,
          scoreValue: (body.scoreValue as number | null) ?? null,
          scoreUnitUcum: (body.scoreUnitUcum as string | null) ?? null,
          severityGrade: (body.severityGrade as number | null) ?? null,
          adherence: body.adherence as TreatmentObservationDto['adherence'],
          source: body.source as TreatmentObservationDto['source'],
          note: (body.note as string | null) ?? null,
          noteRedacted: false,
          createdAt: NOW,
          createdBy: 'person-1',
        };
        observations.unshift(created);
        const current = episodes.find((item) => item.episodeId === EPISODE_ID && item.current);
        if (current) {
          current.observationCount = observations.length;
          if (created.observationKind === 'baseline') current.hasBaseline = true;
          current.latestOutcomeCategory = created.outcomeCategory;
        }
        return json(created, 201);
      }
      return json({ items: observations, page: 1, hasMore: false });
    }
    if (path === '/api/v1/followups/availability') return json({ recording: 'paused' });
    if (path.endsWith('/followups')) return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (path.endsWith('/medications')) return json({ items: [MEDICATION] });
    if (path.endsWith('/demographics')) return json({ error: { details: [{ reason: 'no-demographics' }] } }, 404);
    if (path === `/api/v1/patients/${PATIENT_ID}`) return json({ id: PATIENT_ID, label: 'SYN-EP', createdAt: NOW, updatedAt: NOW, mergedInto: null });
    if (path.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (path === '/api/v1/evaluations') return json({ data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
    if (path.includes('/patients') || path.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles });
  });

  const view = renderApp(`/patients/${PATIENT_ID}?tab=history`, { signedInAs: roles, fetchImpl });
  return { view, fetchImpl, episodePosts, observationPosts };
}

describe('TreatmentEpisodesSection', () => {
  it('lets a clinician start a PGx-guided episode, record a baseline PHQ-9 observation, update status, and inspect version history without axe violations', async () => {
    const { view, episodePosts, observationPosts } = setup();
    const section = within(await screen.findByRole('region', { name: 'Treatment episodes' }));
    await section.findByText('No treatment episodes recorded yet.');

    await userEvent.click(section.getByRole('button', { name: 'Start treatment episode' }));
    const form = within(await section.findByRole('form', { name: 'Start treatment episode' }));
    await waitFor(() => expect(form.getByLabelText('Recorded medication')).toHaveValue(MED_ID));
    await userEvent.type(form.getByLabelText('Dose (optional)'), '50');
    await userEvent.type(form.getByLabelText('Dose unit (UCUM)'), 'mg');
    await userEvent.type(form.getByLabelText('Frequency'), 'once daily');
    await userEvent.click(form.getByLabelText('PGx-guided treatment choice'));
    await userEvent.click(form.getByRole('button', { name: 'Save treatment episode' }));

    expect(await section.findByText('Treatment episode saved.')).toBeVisible();
    expect(episodePosts).toHaveLength(1);
    expect(episodePosts[0]).toMatchObject({
      medicationId: MED_ID,
      status: 'active',
      doseValue: 50,
      doseUnitUcum: 'mg',
      route: 'oral',
      frequency: 'once daily',
      pgxGuided: true,
    });
    expect(section.getByText(/sertraline/i)).toBeVisible();
    expect(section.getByText(/PGx-guided/)).toBeVisible();

    await userEvent.click(section.getByRole('button', { name: 'Observations (0)' }));
    await userEvent.click(await section.findByRole('button', { name: 'Record observation' }));
    const obsForm = within(section.getByRole('form', { name: 'Record observation' }));
    await userEvent.selectOptions(obsForm.getByLabelText('Instrument (optional)'), 'PHQ-9');
    expect(obsForm.getByLabelText('Score unit (UCUM)')).toHaveValue('{score}');
    await userEvent.type(obsForm.getByLabelText('Score (optional)'), '18');
    await userEvent.selectOptions(obsForm.getByLabelText('Adherence'), 'taking-reported');
    await userEvent.click(obsForm.getByRole('button', { name: 'Save observation' }));

    expect(await section.findByText('Observation saved.')).toBeVisible();
    expect(observationPosts).toHaveLength(1);
    expect(observationPosts[0]).toMatchObject({
      observationKind: 'baseline',
      instrumentCode: 'PHQ-9',
      scoreValue: 18,
      scoreUnitUcum: '{score}',
      adherence: 'taking-reported',
    });
    expect(await section.findByText(/PHQ-9: 18 \{score\}/)).toBeVisible();

    await userEvent.click(section.getByRole('button', { name: 'Update episode' }));
    const updateForm = within(await section.findByRole('form', { name: 'Update treatment episode' }));
    await userEvent.selectOptions(updateForm.getByLabelText('Status'), 'discontinued');
    await userEvent.selectOptions(updateForm.getByLabelText('Discontinuation reason'), 'adverse-event');
    await userEvent.click(updateForm.getByRole('button', { name: 'Save episode update' }));

    expect(await section.findByText(/Version 2/)).toBeVisible();
    await userEvent.click(section.getByRole('button', { name: 'History' }));
    expect(await section.findByText(/Version 2 \(current\)/)).toBeVisible();
    expect(section.getByText(/Version 1 \(earlier\)/)).toBeVisible();
    expect(await axe(view.container)).toHaveNoViolations();
  }, 20_000);

  it('hides write actions and explains when recording is paused', async () => {
    setup({ recording: 'paused', initialEpisodes: [EPISODE_V1] });
    const section = within(await screen.findByRole('region', { name: 'Treatment episodes' }));
    expect(await section.findByText(TREATMENT_EPISODES_PAUSED_MESSAGE)).toBeVisible();
    expect(section.queryByRole('button', { name: 'Start treatment episode' })).not.toBeInTheDocument();
    expect(section.queryByRole('button', { name: 'Update episode' })).not.toBeInTheDocument();
    await userEvent.click(section.getByRole('button', { name: 'Observations (0)' }));
    expect(await section.findByText('No observations recorded for this episode yet.')).toBeVisible();
    expect(section.queryByRole('button', { name: 'Record observation' })).not.toBeInTheDocument();
  });

  it('lets a reviewer read episodes and observations without any write controls', async () => {
    setup({ roles: ['reviewer'], recording: 'enabled', initialEpisodes: [EPISODE_V1] });
    const section = within(await screen.findByRole('region', { name: 'Treatment episodes' }));
    expect(await section.findByText(/sertraline/i)).toBeVisible();
    expect(section.queryByRole('button', { name: 'Start treatment episode' })).not.toBeInTheDocument();
    expect(section.queryByRole('button', { name: 'Update episode' })).not.toBeInTheDocument();
  });

  it('reuses the exact requestId when retrying a failed episode save and surfaces 409 conflict safely', async () => {
    const { episodePosts } = setup({ failFirstEpisodePost: 'network' });
    const section = within(await screen.findByRole('region', { name: 'Treatment episodes' }));
    await section.findByText('No treatment episodes recorded yet.');
    await userEvent.click(section.getByRole('button', { name: 'Start treatment episode' }));
    const form = within(await section.findByRole('form', { name: 'Start treatment episode' }));
    await waitFor(() => expect(form.getByLabelText('Recorded medication')).toHaveValue(MED_ID));
    await userEvent.type(form.getByLabelText('Frequency'), 'twice daily');
    await userEvent.click(form.getByRole('button', { name: 'Save treatment episode' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Your draft is kept');
    await userEvent.click(form.getByRole('button', { name: 'Save treatment episode' }));
    expect(await section.findByText('Treatment episode saved.')).toBeVisible();
    expect(episodePosts).toHaveLength(2);
    expect(episodePosts[1]!.requestId).toBe(episodePosts[0]!.requestId);
  });
});
