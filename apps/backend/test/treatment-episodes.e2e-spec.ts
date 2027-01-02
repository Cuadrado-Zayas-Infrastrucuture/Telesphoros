import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { TREATMENT_EPISODE_WRITES_PAUSED } from '@telesphoros/shared-types';
import { BUNDLED_DRUG_LIST } from '@telesphoros/shared-types/drug-list-data';
import { ENV, type Env } from '../src/config/env';
import { Database } from '../src/db/database';
import { LedgerVerifier } from '../src/ledger/verifier';
import { createTestApp, usingPostgres } from './helpers/app';
import { createEphemeralDatabase, type EphemeralDatabase } from './helpers/database';
import { LabPipeline, type Person } from './helpers/lab-pipeline';
import { bearer } from './helpers/tokens';

(usingPostgres() ? describe : describe.skip)('treatment episodes and longitudinal outcomes: real PostgreSQL HTTP contract', () => {
  let db: EphemeralDatabase;
  let app: NestExpressApplication;
  let lab: LabPipeline;
  let verifier: LedgerVerifier;

  beforeAll(async () => {
    db = await createEphemeralDatabase();
    app = await createTestApp({ postgresUrl: db.appUrl, medicationWrites: 'enabled', treatmentEpisodeWrites: 'enabled' });
    verifier = LedgerVerifier.connect(db.verifierUrl);
  }, 60_000);

  beforeEach(() => {
    lab = new LabPipeline(app, db.adminUrl);
  });

  afterAll(async () => {
    await verifier?.close();
    await app?.close();
    await db?.drop();
  });

  const postEpisode = (who: Person, patient: string, body: object) => lab.api().post(`/api/v1/patients/${patient}/treatment-episodes`).set(bearer(who.token)).send(body);
  const getEpisodes = (who: Person, patient: string, query = '') => lab.api().get(`/api/v1/patients/${patient}/treatment-episodes${query}`).set(bearer(who.token));
  const postObservation = (who: Person, patient: string, episodeId: string, body: object) =>
    lab.api().post(`/api/v1/patients/${patient}/treatment-episodes/${episodeId}/observations`).set(bearer(who.token)).send(body);
  const getObservations = (who: Person, patient: string, episodeId: string, query = '') =>
    lab.api().get(`/api/v1/patients/${patient}/treatment-episodes/${episodeId}/observations${query}`).set(bearer(who.token));
  const getSummary = (who: Person) => lab.api().get('/api/v1/treatment-episodes/summary').set(bearer(who.token));

  async function addMedication(who: Person, patient: string, index = 0) {
    return (
      await lab
        .api()
        .post(`/api/v1/patients/${patient}/medications`)
        .set(bearer(who.token))
        .send({
          requestId: randomUUID(),
          rxcui: BUNDLED_DRUG_LIST!.entries[index]!.rxcui,
          listVersion: BUNDLED_DRUG_LIST!.version,
          status: 'active',
          source: 'clinician-entered',
          startMonth: '2026-12',
        })
        .expect(201)
    ).body as { id: string; drugRxcui: string; drugName: string };
  }

  const activeEpisodeBody = (medicationId: string, overrides: Record<string, unknown> = {}) => ({
    requestId: randomUUID(),
    medicationId,
    evaluationId: null,
    decisionId: null,
    status: 'active',
    startedOn: '2026-12-15',
    endedOn: null,
    discontinuationReason: null,
    doseValue: 50,
    doseUnitUcum: 'mg',
    route: 'oral',
    frequency: 'once daily',
    indicationSystem: 'ICD-10-CM',
    indicationCode: 'F32.9',
    indicationDisplay: 'Major depressive disorder, single episode, unspecified',
    pgxGuided: true,
    source: 'clinician-entered',
    note: 'Started synthetic PGx-guided course.',
    ...overrides,
  });

  it('records versioned episodes, structured observations, enforces idempotency/conflicts, and verifies the ledger chain', async () => {
    const clinician = await lab.person('SYN-te-clinician', ['clinician']);
    const reviewer = await lab.person('SYN-te-reviewer', ['reviewer']);
    const patient = await lab.patient(clinician);
    const medication = await addMedication(clinician, patient, 0);

    const avail = (await lab.api().get('/api/v1/treatment-episodes/availability').set(bearer(clinician.token)).expect(200)).body;
    expect(avail).toEqual({ recording: 'enabled' });

    const reqId = randomUUID();
    const v1Body = activeEpisodeBody(medication.id, { requestId: reqId });
    const v1 = (await postEpisode(clinician, patient, v1Body).expect(201)).body;
    expect(v1).toMatchObject({
      patientId: patient,
      medicationId: medication.id,
      version: 1,
      current: true,
      status: 'active',
      doseValue: 50,
      doseUnitUcum: 'mg',
      route: 'oral',
      frequency: 'once daily',
      indicationSystem: 'ICD-10-CM',
      indicationCode: 'F32.9',
      pgxGuided: true,
      observationCount: 0,
      hasBaseline: false,
      latestOutcomeCategory: null,
    });

    // Idempotent replay with identical requestId returns the original row; reused requestId with altered payload returns 409.
    const replay = (await postEpisode(clinician, patient, v1Body).expect(201)).body;
    expect(replay.id).toBe(v1.id);
    await postEpisode(clinician, patient, { ...v1Body, doseValue: 75 }).expect(409);

    // Dose adjustment to version 2, then stale version 1 update refused with 409.
    const v2 = (
      await postEpisode(clinician, patient, activeEpisodeBody(medication.id, { episodeId: v1.episodeId, expectedVersion: 1, doseValue: 100, note: 'Titrated to 100 mg.' })).expect(
        201,
      )
    ).body;
    expect(v2).toMatchObject({ episodeId: v1.episodeId, version: 2, current: true, doseValue: 100 });
    await postEpisode(clinician, patient, activeEpisodeBody(medication.id, { episodeId: v1.episodeId, expectedVersion: 1, doseValue: 125 })).expect(409);

    // Baseline observation (allowed before or on startedOn) + follow-up PHQ-9 + adverse-event CTCAE v5.
    const baselineReq = randomUUID();
    const baselineBody = {
      requestId: baselineReq,
      episodeVersionId: v1.id,
      observationKind: 'baseline',
      observedOn: '2026-12-14',
      observedTimezone: 'America/Puerto_Rico',
      outcomeCategory: 'not-assessed',
      instrumentCode: 'PHQ-9',
      instrumentVersion: '1.0',
      codingSystem: 'LOINC',
      codingCode: '44261-6',
      scoreValue: 19,
      scoreUnitUcum: '{score}',
      severityGrade: null,
      adherence: 'taking-reported',
      source: 'clinician-assessed',
      note: 'Pre-treatment baseline PHQ-9.',
    };
    const baseline = (await postObservation(clinician, patient, v1.episodeId, baselineBody).expect(201)).body;
    expect(baseline).toMatchObject({ episodeId: v1.episodeId, episodeVersionId: v1.id, observationKind: 'baseline', scoreValue: 19, scoreUnitUcum: '{score}' });
    expect((await postObservation(clinician, patient, v1.episodeId, baselineBody).expect(201)).body.id).toBe(baseline.id);
    await postObservation(clinician, patient, v1.episodeId, { ...baselineBody, scoreValue: 15 }).expect(409);

    // Future observation date and post-baseline date preceding episode startedOn are rejected.
    await postObservation(clinician, patient, v1.episodeId, { ...baselineBody, requestId: randomUUID(), observedOn: '2099-01-01' }).expect(400);
    await postObservation(clinician, patient, v1.episodeId, {
      ...baselineBody,
      requestId: randomUUID(),
      observationKind: 'follow-up',
      observedOn: '2026-12-10',
      outcomeCategory: 'improved',
    }).expect(400);

    const followup = (
      await postObservation(clinician, patient, v1.episodeId, {
        requestId: randomUUID(),
        observationKind: 'follow-up',
        observedOn: '2026-12-28',
        observedTimezone: 'America/Puerto_Rico',
        outcomeCategory: 'improved',
        instrumentCode: 'PHQ-9',
        instrumentVersion: '1.0',
        codingSystem: 'LOINC',
        codingCode: '44261-6',
        scoreValue: 8,
        scoreUnitUcum: '{score}',
        severityGrade: null,
        adherence: 'taking-reported',
        source: 'clinician-assessed',
        note: 'Symptoms improved on titrated dose.',
      }).expect(201)
    ).body;
    expect(followup.episodeVersionId).toBe(v2.id);

    // Reviewer can read episodes & observations, but cannot write.
    const listed = (await getEpisodes(reviewer, patient).expect(200)).body;
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({ id: v2.id, version: 2, observationCount: 2, hasBaseline: true, latestOutcomeCategory: 'improved' });
    const history = (await getEpisodes(reviewer, patient, `?episodeId=${v1.episodeId}`).expect(200)).body;
    expect(history.items.map((item: { version: number }) => item.version)).toEqual([2, 1]);
    const obsList = (await getObservations(reviewer, patient, v1.episodeId).expect(200)).body;
    expect(obsList.items.map((item: { id: string }) => item.id)).toEqual([followup.id, baseline.id]);
    await postEpisode(reviewer, patient, activeEpisodeBody(medication.id)).expect(403);
    await postObservation(reviewer, patient, v1.episodeId, { ...baselineBody, requestId: randomUUID() }).expect(403);

    // Cryptographic ledger verification passes across treatment-episode and treatment-observation events.
    expect(await verifier.verify(lab.tenant)).toMatchObject({ status: 'ok', failures: [] });
    expect(await lab.count('ledger_events', "tenant_id=$1 AND event_type='treatment-episode'", [lab.tenant])).toBe(2);
    expect(await lab.count('ledger_events', "tenant_id=$1 AND event_type='treatment-observation'", [lab.tenant])).toBe(2);
  });

  it('computes explicit per-patient and per-episode cohort denominators without double-counting observations', async () => {
    const clinician = await lab.person('SYN-te-summary', ['clinician']);
    const p1 = await lab.patient(clinician);
    const p2 = await lab.patient(clinician);
    const m1a = await addMedication(clinician, p1, 0);
    const m1b = await addMedication(clinician, p1, 1);
    const m2a = await addMedication(clinician, p2, 0);

    // Patient 1, Episode A: PGx-guided active, baseline + follow-up (improved).
    const ep1a = (await postEpisode(clinician, p1, activeEpisodeBody(m1a.id, { pgxGuided: true })).expect(201)).body;
    await postObservation(clinician, p1, ep1a.episodeId, {
      requestId: randomUUID(),
      observationKind: 'baseline',
      observedOn: '2026-12-15',
      observedTimezone: 'America/Puerto_Rico',
      outcomeCategory: 'not-assessed',
      instrumentCode: 'PHQ-9',
      instrumentVersion: null,
      codingSystem: null,
      codingCode: null,
      scoreValue: 18,
      scoreUnitUcum: '{score}',
      severityGrade: null,
      adherence: 'taking-reported',
      source: 'clinician-assessed',
      note: null,
    }).expect(201);
    await postObservation(clinician, p1, ep1a.episodeId, {
      requestId: randomUUID(),
      observationKind: 'follow-up',
      observedOn: '2026-12-29',
      observedTimezone: 'America/Puerto_Rico',
      outcomeCategory: 'improved',
      instrumentCode: 'PHQ-9',
      instrumentVersion: null,
      codingSystem: null,
      codingCode: null,
      scoreValue: 9,
      scoreUnitUcum: '{score}',
      severityGrade: null,
      adherence: 'taking-reported',
      source: 'clinician-assessed',
      note: null,
    }).expect(201);

    // Patient 1, Episode B: discontinued due to grade 3 adverse event (two AE observations -> still 1 episode vote).
    const ep1b = (
      await postEpisode(
        clinician,
        p1,
        activeEpisodeBody(m1b.id, {
          pgxGuided: false,
          status: 'discontinued',
          endedOn: '2026-12-22',
          discontinuationReason: 'adverse-event',
        }),
      ).expect(201)
    ).body;
    await postObservation(clinician, p1, ep1b.episodeId, {
      requestId: randomUUID(),
      observationKind: 'adverse-event',
      observedOn: '2026-12-20',
      observedTimezone: 'America/Puerto_Rico',
      outcomeCategory: 'worsened',
      instrumentCode: 'CTCAE-v5',
      instrumentVersion: '5.0',
      codingSystem: 'CTCAE',
      codingCode: '10028813',
      scoreValue: null,
      scoreUnitUcum: null,
      severityGrade: 2,
      adherence: 'taking-reported',
      source: 'clinician-assessed',
      note: 'Grade 2 nausea.',
    }).expect(201);
    await postObservation(clinician, p1, ep1b.episodeId, {
      requestId: randomUUID(),
      observationKind: 'adverse-event',
      observedOn: '2026-12-22',
      observedTimezone: 'America/Puerto_Rico',
      outcomeCategory: 'adverse-event-stop',
      instrumentCode: 'CTCAE-v5',
      instrumentVersion: '5.0',
      codingSystem: 'CTCAE',
      codingCode: '10028813',
      scoreValue: null,
      scoreUnitUcum: null,
      severityGrade: 3,
      adherence: 'not-taking-reported',
      source: 'clinician-assessed',
      note: 'Stopped for grade 3 reaction.',
    }).expect(201);

    // Patient 2, Episode C: active, no observations yet.
    await postEpisode(clinician, p2, activeEpisodeBody(m2a.id, { pgxGuided: true })).expect(201);

    const summary = (await getSummary(clinician).expect(200)).body;
    expect(summary).toMatchObject({
      definition: 'treatment-episode-outcomes-v1',
      distinctPatients: 2,
      distinctEpisodes: 3,
      pgxGuidedEpisodes: 2,
      episodesWithBaseline: 1,
      episodesWithBaselineAndFollowup: 1,
      adverseEventEpisodes: 1,
      severeAdverseEventEpisodes: 1,
      byStatus: { active: 2, paused: 0, completed: 0, discontinued: 1 },
      byLatestOutcome: {
        improved: 1,
        unchanged: 0,
        worsened: 0,
        adverseEventStop: 1,
        lackOfEfficacyStop: 0,
        completed: 0,
        notAssessed: 0,
        noObservation: 1,
      },
    });
  });

  it('refuses writes onto merged source charts, exposes group-scoped reads, enforces tenant/append-only/use-eligibility invariants, and respects the write pause switch', async () => {
    const clinician = await lab.person('SYN-te-guard', ['clinician']);
    const reviewer = await lab.person('SYN-te-guard-rev', ['reviewer']);
    const other = new LabPipeline(app, db.adminUrl);
    const outsider = await other.person('SYN-te-outsider', ['clinician']);

    const sourcePatient = await lab.patient(clinician);
    const targetPatient = await lab.patient(clinician);
    const med = await addMedication(clinician, sourcePatient, 0);
    const ep = (await postEpisode(clinician, sourcePatient, activeEpisodeBody(med.id)).expect(201)).body;

    // Cross-tenant isolation at HTTP and PostgreSQL RLS layers.
    await getEpisodes(outsider, sourcePatient).expect(404);
    await postEpisode(outsider, sourcePatient, activeEpisodeBody(med.id)).expect(404);
    const database = app.get(Database);
    const invisible = await database.withTenant(other.tenant, (c) => c.query('SELECT id FROM treatment_episodes WHERE id = $1', [ep.id]));
    expect(invisible.rows).toEqual([]);

    // Append-only mutation refusal at DB layer.
    for (const sql of ['UPDATE treatment_episodes SET frequency = frequency WHERE id = $1', 'DELETE FROM treatment_episodes WHERE id = $1']) {
      await expect(database.withTenant(lab.tenant, (c) => c.query(sql, [ep.id]))).rejects.toThrow();
    }

    // Secondary-use eligibility stays fail-closed for treatment episodes.
    const elig = await database.withTenant(lab.tenant, (c) =>
      c.query("SELECT eligible, reason_codes FROM use_eligibility($1, $2, 'research', 'cohort', 'de-identified', 'treatment-episode', $3, now())", [
        lab.tenant,
        sourcePatient,
        ep.id,
      ]),
    );
    expect(elig.rows[0].eligible).toBe(false);
    expect(elig.rows[0].reason_codes).toContain('origin-unknown');

    // Merge sourcePatient into targetPatient: writes onto merged source are refused (409), while target?scope=group shows source episodes.
    const proposal = (
      await lab
        .api()
        .post('/api/v1/patient-merges')
        .set(bearer(clinician.token))
        .send({ kind: 'merge', sourcePatientId: sourcePatient, targetPatientId: targetPatient, reasonCode: 'entered-twice' })
        .expect(201)
    ).body;
    await lab.api().post(`/api/v1/patient-merges/${proposal.id}/decision`).set(bearer(reviewer.token)).send({ decision: 'approved' }).expect(201);

    const refusedMergedWrite = await postEpisode(clinician, sourcePatient, activeEpisodeBody(med.id, { episodeId: ep.episodeId, expectedVersion: 1, doseValue: 75 })).expect(409);
    expect(refusedMergedWrite.body.error?.code).toBe('CONFLICT');
    expect(refusedMergedWrite.body.error?.details?.[0]?.reason).toBe('patient-merged');
    const grouped = (await getEpisodes(clinician, targetPatient, '?scope=group').expect(200)).body;
    expect(grouped.items.map((item: { id: string }) => item.id)).toEqual([ep.id]);

    // Write-pause and production-refusal switch.
    const env = app.get<Env>(ENV);
    const prevWrites = env.TREATMENT_EPISODE_WRITES;
    const prevNodeEnv = env.NODE_ENV;
    const prevSynthetic = env.SYNTHETIC_ASSESSMENT;
    try {
      env.TREATMENT_EPISODE_WRITES = 'disabled';
      expect((await lab.api().get('/api/v1/treatment-episodes/availability').set(bearer(clinician.token)).expect(200)).body).toEqual({ recording: 'paused' });
      const paused = await postEpisode(clinician, targetPatient, activeEpisodeBody(med.id)).expect(503);
      expect(paused.body.error?.details?.[0]?.reason).toBe(TREATMENT_EPISODE_WRITES_PAUSED);

      env.TREATMENT_EPISODE_WRITES = 'enabled';
      env.NODE_ENV = 'production';
      env.SYNTHETIC_ASSESSMENT = 'disabled';
      expect((await lab.api().get('/api/v1/treatment-episodes/availability').set(bearer(clinician.token)).expect(200)).body).toEqual({ recording: 'paused' });
      await postEpisode(clinician, targetPatient, activeEpisodeBody(med.id)).expect(503);

      env.SYNTHETIC_ASSESSMENT = 'enabled';
      expect((await lab.api().get('/api/v1/treatment-episodes/availability').set(bearer(clinician.token)).expect(200)).body).toEqual({ recording: 'enabled' });
    } finally {
      env.TREATMENT_EPISODE_WRITES = prevWrites;
      env.NODE_ENV = prevNodeEnv;
      env.SYNTHETIC_ASSESSMENT = prevSynthetic;
    }
  });
});
