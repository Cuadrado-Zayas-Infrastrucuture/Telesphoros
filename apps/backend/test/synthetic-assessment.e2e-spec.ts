import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { evaluationDtoSchema, undecidedResultsResponseSchema } from '@telesphoros/shared-types';
import { ROLES_KEY } from '../src/auth/decorators';
import { GenomicProfileController } from '../src/genomic-profile/genomic-profile.controller';
import { EvaluationsController } from '../src/lab-reports/evaluations.controller';
import { EvaluationsService } from '../src/lab-reports/evaluations.service';
import { LabReportsModule } from '../src/lab-reports/lab-reports.module';
import { REQUIRES_PIPELINE, UNLOCKED_BY_SYNTHETIC_ASSESSMENT } from '../src/lab-reports/pipeline-switch';
import { StructuredBasisChangedError } from '../src/ledger/ledger-types';
import { LedgerVerifier } from '../src/ledger/verifier';
import { PatientLinkQuarantineController, ReportPatientLinkController } from '../src/patient-identity/patient-identity.controller';
import { StructuredPreviewController } from '../src/patient-identity/structured-preview.controller';
import { ReviewQueueController } from '../src/patient-identity/review-queue.controller';
import { LedgerRecordsRepository } from '../src/storage/ledger-records.repository';
import { createTestApp, usingPostgres, usingS3 } from './helpers/app';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from './helpers/database';
import { LabPipeline } from './helpers/lab-pipeline';
import { type Decision, REASON, structuredFixtures, type Prepared } from './helpers/structured-fixtures';
import { bearer } from './helpers/tokens';

// 032 S3, PR 3a: SYNTHETIC_ASSESSMENT is the switch that lets an environment holding only synthetic data (the synthetic staging) review, assess and read
// assessments of stored structured revisions WITHOUT the lab-report pipeline. These specs boot the application the way that environment runs (the switch on, no
// pipeline, no disposable local run) and walk the whole path over HTTP, then prove the switch opens exactly what it names and nothing else.
type ControllerClass = (new (...args: never[]) => object) & { prototype: Record<string, unknown> };
const ID = '00000000-0000-4000-8000-000000000001';
const REVIEWS = { 'syn-finding-a': 'accepted-as-evidence', 'syn-finding-b': 'accepted-as-evidence' } as const;

function routesOf(controller: ControllerClass) {
  const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
  return Object.getOwnPropertyNames(controller.prototype)
    .filter((name) => name !== 'constructor' && Reflect.getMetadata(METHOD_METADATA, controller.prototype[name] as object) !== undefined)
    .map((name) => ({
      method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, controller.prototype[name] as object) as number]!,
      path: `/api/v1/${base}/${Reflect.getMetadata(PATH_METADATA, controller.prototype[name] as object) as string}`.replace(':id', ID).replace(/\/+/g, '/').replace(/\/$/, ''),
      roles: Reflect.getMetadata(ROLES_KEY, controller.prototype[name] as object) as string[] | undefined,
    }));
}

const pipelineControllers = [
  ...(Reflect.getMetadata('controllers', LabReportsModule) as ControllerClass[]),
  ReportPatientLinkController,
  PatientLinkQuarantineController,
] as ControllerClass[];
// Spec 044: the genomic profile reads current evaluations behind the same gate as the evaluation reads, so the switch opens it too.
const everyControllerTheSwitchCouldTouch = [
  ...pipelineControllers,
  StructuredPreviewController as unknown as ControllerClass,
  ReviewQueueController as unknown as ControllerClass,
  GenomicProfileController as unknown as ControllerClass,
];

describe('what the switch opens (no database needed)', () => {
  it('is exactly the evaluation reads, clinician decisions, the genomic profile, the assessment route, the structured preview and the review queues, by their own marks', () => {
    const unlocked = everyControllerTheSwitchCouldTouch.filter((c) => Reflect.getMetadata(UNLOCKED_BY_SYNTHETIC_ASSESSMENT, c) === true).map((c) => c.name);
    expect(unlocked.sort()).toEqual([
      'ClinicianDecisionsController',
      'EvaluationsController',
      'GenomicProfileController',
      'ReviewQueueController',
      'StructuredAssessmentController',
      'StructuredPreviewController',
    ]);
  });

  it('opens only reads of evaluations: every route of the evaluations controller is a GET', () => {
    expect(routesOf(EvaluationsController as unknown as ControllerClass).map((r) => r.method)).toEqual(['GET', 'GET', 'GET']);
  });

  it('leaves every other pipeline route behind the pipeline gate alone (acknowledgements, renders, disputes, corrections, captures, requests, the ledger)', () => {
    const rest = pipelineControllers.filter((c) => Reflect.getMetadata(UNLOCKED_BY_SYNTHETIC_ASSESSMENT, c) !== true);
    expect(rest.length).toBeGreaterThanOrEqual(9);
    for (const controller of rest) expect(Reflect.getMetadata(REQUIRES_PIPELINE, controller)).toBe(true);
  });
});

(usingPostgres() && usingS3() ? describe : describe.skip)('the synthetic structured assessment over HTTP (real PostgreSQL/S3, the switch on, no pipeline)', () => {
  let app: NestExpressApplication;
  let db: EphemeralDatabase;
  let lab: LabPipeline;
  let prepare: ReturnType<typeof structuredFixtures>['prepare'];
  let verifier: LedgerVerifier;

  beforeAll(async () => {
    db = await createEphemeralDatabase();
    app = await createTestApp({ postgresUrl: db.appUrl, ownerUrl: db.adminUrl, syntheticAssessment: true });
    lab = new LabPipeline(app, db.adminUrl);
    prepare = structuredFixtures(lab).prepare;
    verifier = LedgerVerifier.connect(db.verifierUrl);
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const assess = (s: Prepared, who = s.uploader) => lab.api().post(`/api/v1/reports/${s.reportId}/structured-assessment`).set(bearer(who.token));
  const cell = (r: { outcome: string; strength: string | null; recommendationText: string | null }) => ({ outcome: r.outcome, strength: r.strength, text: r.recommendationText });

  it('walks upload, independent review, assessment and read over HTTP, and reads back the same stored evaluation', async () => {
    const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: REVIEWS });
    const created = await assess(s).expect(201);
    const dto = evaluationDtoSchema.parse(created.body);
    expect(dto).toMatchObject({
      disposition: 'evaluated',
      holdCode: null,
      captureId: null,
      scope: 'synthetic-structured-assessment',
      reportId: s.reportId,
      patientId: s.patientId,
    });
    // Hand-written from the fixtures: GENEA *1/*1 is Normal and GENEB *3/*3 (activity 0) is Low.
    expect(cell(dto.results.find((r) => r.drug === 'drugz')!)).toEqual({ outcome: 'shown', strength: 'Strong', text: 'Z normal-low.' });
    expect(cell(dto.results.find((r) => r.drug === 'drugq')!)).toEqual({ outcome: 'shown', strength: 'Strong', text: 'Q normal.' });

    // The same assessment again is the same evaluation (200), and both reads answer without the pipeline.
    const again = await assess(s).expect(200);
    expect(again.body.id).toBe(dto.id);
    const reviewer = await lab.person('reader', ['reviewer']);
    const read = await lab.api().get(`/api/v1/evaluations/${dto.id}`).set(bearer(reviewer.token)).expect(200);
    expect(evaluationDtoSchema.parse(read.body).id).toBe(dto.id);
    const list = await lab.api().get(`/api/v1/evaluations?patientId=${s.patientId}`).set(bearer(reviewer.token)).expect(200);
    expect(list.body.data.map((e: { id: string }) => e.id)).toContain(dto.id);

    const clinician = await lab.person('syn-decider', ['clinician']);
    const shown = dto.results.find((r) => r.outcome === 'shown')!;
    // Only this assessment's knowledge is loaded here, not the pipeline's, so `same` shows that a structured evaluation is compared with its own set.
    const waiting = undecidedResultsResponseSchema.parse((await lab.api().get('/api/v1/evaluation-results/undecided').set(bearer(clinician.token)).expect(200)).body);
    expect(waiting.data.find((p) => p.patientId === s.patientId)!.results[0]).toEqual({ resultId: shown.id, evaluationId: dto.id, drug: shown.drug, knowledgeStatus: 'same' });
    const decision = await lab
      .api()
      .post(`/api/v1/evaluation-results/${shown.id}/clinician-decisions`)
      .set(bearer(clinician.token))
      .send({
        requestId: randomUUID(),
        evaluationId: dto.id,
        patientId: s.patientId,
        entryKind: 'decision',
        previousEntryId: null,
        response: 'accepted',
        detailCodes: [],
        reviewBy: null,
      })
      .expect(201);
    const hist = await lab.api().get(`/api/v1/evaluation-results/${shown.id}/clinician-decisions`).set(bearer(reviewer.token)).expect(200);
    expect(hist.body.currentDecisionId).toBe(decision.body.id);

    expect(await verifier.verify(lab.tenant, { mode: 'full' })).toMatchObject({ status: 'ok', failures: [] });
  });

  it('assesses the demonstration package as it is stored in the repository, byte for byte', async () => {
    const bytes = readFileSync(resolve(__dirname, '../../../data/fixtures/pgx-structured-demo/package.json'));
    const s = await prepare({}, { bytes, reviews: REVIEWS });
    const dto = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
    expect(dto).toMatchObject({ disposition: 'evaluated', holdCode: null });
    expect(Object.fromEntries(dto.results.map((r) => [r.drug, r.recommendationText]))).toEqual({ drugq: 'Q normal.', drugz: 'Z normal-low.' });
  });

  it('stores a held assessment with its fixed wording when a finding has no independent review', async () => {
    const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: { 'syn-finding-a': 'accepted-as-evidence' } });
    const body = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
    expect(body).toMatchObject({ disposition: 'held', holdCode: 'findings-not-reviewed', results: [] });
    expect(body.hold?.message).toMatch(/second person has not yet accepted/);
  });

  it('refuses a caller who may not assess, and a report with no verified patient link, with nothing stored', async () => {
    const s = await prepare({ a: '*1/*1' }, { reviews: { 'syn-finding-a': 'accepted-as-evidence' } });
    const reader = await lab.person('plain', ['reader']);
    await assess(s, reader).expect(403);
    await lab.api().post(`/api/v1/reports/${s.reportId}/structured-assessment`).expect(401);
    const stranger = await prepare({ a: '*1/*1' }, { save: false });
    await lab
      .api()
      .post(`/api/v1/reports/${stranger.reportId}/structured-preview/patient-link`)
      .set(bearer(stranger.reviewer.token))
      .send({
        patientId: stranger.binding.patientId,
        sha256: stranger.binding.sha256,
        objectVersion: stranger.binding.objectVersion,
        sourcePatientReference: stranger.binding.sourcePatientReference,
        decision: 'rejected',
        basisCode: 'different-person',
      })
      .expect(201);
    await assess(stranger).expect(409);
    expect(await lab.count('evaluations', 'report_id = $1', [stranger.reportId])).toBe(0);
  });

  it('keeps every other pipeline route shut: 503 PIPELINE_DISABLED for someone allowed, with the switch on', async () => {
    const rest = pipelineControllers.filter((c) => Reflect.getMetadata(UNLOCKED_BY_SYNTHETIC_ASSESSMENT, c) !== true).flatMap(routesOf);
    expect(rest.length).toBeGreaterThanOrEqual(20);
    for (const route of rest) {
      const who = await lab.person('allowed', route.roles ?? ['reader']);
      const call = lab.api()[route.method.toLowerCase() as 'get' | 'post'](route.path).set(bearer(who.token));
      const res = route.method === 'POST' ? await call.send({}) : await call;
      expect({ route: `${route.method} ${route.path}`, status: res.status, code: res.body?.error?.code }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 503,
        code: 'PIPELINE_DISABLED',
      });
    }
  });

  describe('the stored evidence is read again after the ledger lock', () => {
    const review = (s: Prepared, findingId: string, decision: Decision) =>
      lab
        .api()
        .post(`/api/v1/reports/${s.reportId}/structured-preview/review`)
        .set(bearer(s.reviewer.token))
        .send({
          requestId: randomUUID(),
          revisionId: s.revisionId,
          patientId: s.binding.patientId,
          sha256: s.binding.sha256,
          objectVersion: s.binding.objectVersion,
          patientLinkDecisionId: s.binding.patientLinkDecisionId,
          findingId,
          decision,
          reasonCode: REASON[decision],
        })
        .expect(201);

    const conflicting = (same: Prepared, text = 'Synthetic changed limitation.') =>
      prepare(
        { a: '*1/*1', b: '*3/*3' },
        {
          same,
          mutate: ({ report }) => {
            report.limitations = [text];
          },
        },
      );
    const resolveSource = (s: Prepared, others: Prepared[], choice: Prepared | 'keep-held' | 'none-usable') =>
      lab
        .api()
        .post(`/api/v1/reports/${s.reportId}/structured-preview/source-resolution`)
        .set(bearer(s.reviewer.token))
        .send({
          requestId: randomUUID(),
          patientId: s.patientId,
          laboratoryId: s.laboratoryId,
          seriesId: 'syn-series-1',
          revision: 1,
          revisionIds: [s, ...others].map((r) => r.revisionId),
          ...(typeof choice === 'string'
            ? { outcome: choice, reasonCode: choice === 'keep-held' ? 'awaiting-laboratory' : 'cannot-establish' }
            : { outcome: 'use-revision', chosenRevisionId: choice.revisionId, reasonCode: 'verified-against-laboratory' }),
        })
        .expect(201);

    async function assessedResult(resolveConflict = false) {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: REVIEWS });
      const other = resolveConflict ? await conflicting(s) : null;
      if (other) await resolveSource(s, [other], s);
      const dto = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      const shown = dto.results.find((r) => r.outcome === 'shown')!;
      const path = `/api/v1/evaluation-results/${shown.id}/clinician-decisions`;
      const auth = bearer(s.uploader.token);
      const body = { requestId: randomUUID(), evaluationId: dto.id, patientId: s.patientId, entryKind: 'decision', previousEntryId: null, response: 'accepted' };
      return { s, path, auth, body, other };
    }

    it.each(['held', 'rejected'] as const)('refuses a new decision when a reviewer later marks one finding %s', async (decision) => {
      const { s, path, auth, body } = await assessedResult();
      expect((await lab.api().get(path).set(auth).expect(200)).body.basis).toEqual(['active']);
      await review(s, 'syn-finding-b', decision);
      const events = await lab.count('ledger_events', 'tenant_id=$1', [lab.tenant]);
      const refused = await lab.api().post(path).set(auth).send(body).expect(409);
      expect(await lab.count('ledger_events', 'tenant_id=$1', [lab.tenant])).toBe(events);
      expect(refused.body.error.details[0].reason).toBe('decision-basis-unavailable');
      expect((await lab.api().get(path).set(auth).expect(200)).body).toMatchObject({ basis: ['not-current'], entries: [] });
    });

    it.each([
      ['review', 'review'],
      ['review', 'decision'],
      ['resolution', 'resolution'],
      ['resolution', 'decision'],
    ])('serializes the %s and clinical decision when the %s reaches the ledger first', async (change, first) => {
      const { s, path, auth, body, other } = await assessedResult(change === 'resolution');
      const decide = () => lab.api().post(path).set(auth).send(body);
      const hold = () => (other ? resolveSource(s, [other], 'keep-held') : review(s, 'syn-finding-b', 'held'));
      // Only these two HTTP requests use this disposable database. Hold the head row until both
      // writers are queued in the intended order, without relying on which network call is faster.
      const decideFirst = first === 'decision';
      const response = await withAdmin(db.adminUrl, async (blocker) => {
        const waitForWriters = async (count: number) => {
          const deadline = Date.now() + 2500;
          do {
            const waiting = await lab.count('pg_stat_activity', 'datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0');
            if (waiting >= count) return;
          } while (Date.now() < deadline);
          throw new Error('Expected both requests to queue behind the ledger lock');
        };
        await blocker.query('BEGIN');
        await blocker.query('SELECT 1 FROM ledger_heads WHERE tenant_id = $1 FOR UPDATE', [lab.tenant]);
        const one = Promise.resolve(decideFirst ? decide() : hold());
        let two: typeof one;
        try {
          await waitForWriters(1);
          two = Promise.resolve(decideFirst ? hold() : decide());
          await waitForWriters(2);
        } finally {
          await blocker.query('ROLLBACK');
        }
        const results = await Promise.all([one, two]);
        return results[decideFirst ? 0 : 1];
      });
      expect(response.status).toBe(decideFirst ? 201 : 409);
      const retry = await decide().expect(decideFirst ? 200 : 409);
      if (decideFirst) {
        expect(retry.body.id).toBe(response.body.id);
        const changed = await lab
          .api()
          .post(path)
          .set(auth)
          .send({ ...body, note: 'Synthetic change' })
          .expect(409);
        expect(changed.body.error.details[0].reason).toBe('request-id-reused');
      } else expect(retry.body.error.details[0].reason).toBe('decision-basis-unavailable');
      const history = (await lab.api().get(path).set(auth).expect(200)).body;
      expect(history.basis).toEqual(['not-current']);
      expect(history.entries).toHaveLength(decideFirst ? 1 : 0);
      expect(await verifier.verify(lab.tenant, { mode: 'full' })).toMatchObject({ status: 'ok', failures: [] });
    });

    it('removes a changed assessment from current reads until reassessment, without erasing history', async () => {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: REVIEWS });
      const auth = bearer(s.uploader.token);
      const get = async (path: string) => (await lab.api().get(`/api/v1/${path}`).set(auth).expect(200)).body;
      const original = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      const current = async () => {
        const waiting = undecidedResultsResponseSchema.parse(await get('evaluation-results/undecided'));
        const profile = await get(`patients/${s.patientId}/genomic-profile`);
        const list = await get(`evaluations?patientId=${s.patientId}&current=true`);
        return {
          queue: waiting.data.find((p) => p.patientId === s.patientId)?.results[0]?.evaluationId,
          profile: profile.genes[0]?.sources[0]?.evaluationId,
          list: list.data.map((e: { id: string }) => e.id),
        };
      };
      expect(await current()).toEqual({ queue: original.id, profile: original.id, list: [original.id] });
      await review(s, 'syn-finding-b', 'held');
      const empty = { queue: undefined, profile: undefined, list: [] };
      expect(await current()).toStrictEqual(empty);
      expect(evaluationDtoSchema.parse(await get(`evaluations/${original.id}`))).toMatchObject({ current: false, results: original.results });
      await review(s, 'syn-finding-b', 'accepted-as-evidence');
      expect(await current()).toStrictEqual(empty);
      const next = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      expect(next.id).not.toBe(original.id);
      expect(await current()).toEqual({ queue: next.id, profile: next.id, list: [next.id] });
      expect(await verifier.verify(lab.tenant, { mode: 'full' })).toMatchObject({ status: 'ok', failures: [] });
    });

    it('keeps an unrelated series and an explicit hold current on the same chart', async () => {
      const { s, auth } = await assessedResult();
      const other = await prepare(
        { a: '*1/*1', b: '*3/*3' },
        {
          same: s,
          reviews: REVIEWS,
          mutate: ({ report }) => {
            Object.assign(report, { seriesId: 'syn-other-series', accession: 'syn-other-accession', id: 'syn-other-report' });
          },
        },
      );
      const independent = evaluationDtoSchema.parse((await assess(other).expect(201)).body);
      await review(s, 'syn-finding-b', 'held');
      const held = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      expect(held).toMatchObject({ current: true, disposition: 'held', results: [] });
      const list = await lab.api().get(`/api/v1/evaluations?patientId=${s.patientId}&current=true`).set(auth).expect(200);
      expect(list.body.data.map((e: { id: string }) => e.id)).toEqual([independent.id, held.id]);
    });

    const amended = (same: Prepared) =>
      prepare(
        { a: '*1/*1', b: '*3/*3' },
        {
          same,
          mutate: ({ report }) => Object.assign(report, { id: 'syn-report-2', revision: 2, previousRevisionId: 'syn-report-1', status: 'amended' }),
        },
      );

    it('retires the older report as soon as an amendment is stored, even before the new findings are reviewed', async () => {
      const { s, path, auth, body } = await assessedResult();
      const get = async (url: string) =>
        (
          await lab
            .api()
            .get('/api/v1/' + url)
            .set(auth)
            .expect(200)
        ).body;
      const list = () => get(`evaluations?patientId=${s.patientId}&current=true`);
      const next = await amended(s);
      const events = await lab.count('ledger_events', 'tenant_id=$1', [lab.tenant]);
      const refused = await lab.api().post(path).set(auth).send(body).expect(409);
      expect(refused.body.error.details[0].reason).toBe('decision-basis-unavailable');
      expect(await lab.count('ledger_events', 'tenant_id=$1', [lab.tenant])).toBe(events);
      expect((await lab.api().get(path).set(auth).expect(200)).body).toMatchObject({ basis: ['not-current'], entries: [] });
      expect((await list()).data).toEqual([]);
      expect((await get(`patients/${s.patientId}/genomic-profile`)).genes).toEqual([]);
      expect(undecidedResultsResponseSchema.parse(await get('evaluation-results/undecided')).data.some((p) => p.patientId === s.patientId)).toBe(false);
      expect(await get(`evaluations/${body.evaluationId}`)).toMatchObject({ current: false, disposition: 'evaluated' });
      await assess(s).expect(409);
      expect((await assess(next).expect(201)).body).toMatchObject({ current: true, holdCode: 'findings-not-reviewed' });
      for (const id of Object.keys(REVIEWS)) await review(next, id, 'accepted-as-evidence');
      const replacement = evaluationDtoSchema.parse((await assess(next).expect(201)).body);
      expect(replacement).toMatchObject({ current: true, disposition: 'evaluated' });
      expect((await list()).data.map((e: { id: string }) => e.id)).toEqual([replacement.id]);
    });

    it('distinguishes identical uploads from conflicting sources and never revives a result on re-selection', async () => {
      const { s, path, auth, body } = await assessedResult();
      const current = async (id: string) => (await lab.api().get(`/api/v1/evaluations/${id}`).set(auth).expect(200)).body.current;
      const copy = await prepare({ a: '*1/*1', b: '*3/*3' }, { same: s });
      expect(await current(body.evaluationId)).toBe(true);
      const other = await conflicting(s);
      expect(await current(body.evaluationId)).toBe(false);
      await lab.api().post(path).set(auth).send(body).expect(409);
      const set = [copy, other];
      await resolveSource(s, set, s);
      expect(await current(body.evaluationId)).toBe(false);
      const first = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      expect(first).toMatchObject({ current: true, disposition: 'evaluated' });
      expect((await assess(s).expect(200)).body.id).toBe(first.id);
      const freshPath = `/api/v1/evaluation-results/${first.results.find((r) => r.outcome === 'shown')!.id}/clinician-decisions`;
      await resolveSource(s, set, other);
      expect(await current(first.id)).toBe(false);
      await lab
        .api()
        .post(freshPath)
        .set(auth)
        .send({ ...body, evaluationId: first.id })
        .expect(409);
      await assess(s).expect(409);
      await resolveSource(s, set, s);
      expect(await current(first.id)).toBe(false);
      const second = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      expect(second).toMatchObject({ current: true, disposition: 'evaluated' });
      expect(second.id).not.toBe(first.id);
      const third = await conflicting(s, 'A third synthetic source.');
      expect(await current(second.id)).toBe(false);
      await resolveSource(s, [...set, third], s);
      expect(await current(second.id)).toBe(false);
      expect((await assess(s).expect(201)).body).toMatchObject({ current: true, disposition: 'evaluated' });
      expect(await verifier.verify(lab.tenant, { mode: 'full' })).toMatchObject({ status: 'ok', failures: [] });
    });

    it.each(['keep-held', 'none-usable'] as const)('blocks a new decision when an independent reviewer changes the resolution to %s', async (outcome) => {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: REVIEWS });
      const other = await conflicting(s);
      await resolveSource(s, [other], s);
      const dto = evaluationDtoSchema.parse((await assess(s).expect(201)).body);
      const path = `/api/v1/evaluation-results/${dto.results.find((r) => r.outcome === 'shown')!.id}/clinician-decisions`;
      const auth = bearer(s.uploader.token);
      expect((await lab.api().get(path).set(auth).expect(200)).body.basis).toEqual(['active']);
      await resolveSource(s, [other], outcome);
      const refused = await lab
        .api()
        .post(path)
        .set(auth)
        .send({ requestId: randomUUID(), evaluationId: dto.id, patientId: s.patientId, entryKind: 'decision', previousEntryId: null, response: 'accepted' })
        .expect(409);
      expect(refused.body.error.details[0].reason).toBe('decision-basis-unavailable');
      expect((await assess(s).expect(201)).body).toMatchObject({ current: true, disposition: 'held', holdCode: 'source-conflict', results: [] });
    });

    it('records a new current hold when the chosen source becomes disputed again', async () => {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: REVIEWS });
      const other = await conflicting(s);
      const original = (await assess(s).expect(201)).body;
      expect(original).toMatchObject({ current: true, holdCode: 'source-conflict' });
      await resolveSource(s, [other], s);
      expect((await assess(s).expect(201)).body).toMatchObject({ current: true, disposition: 'evaluated' });
      await conflicting(s, 'New synthetic source after selection.');
      const held = (await assess(s).expect(201)).body;
      expect(held).toMatchObject({ current: true, holdCode: 'source-conflict', results: [] });
      expect(held.id).not.toBe(original.id);
      expect((await assess(s).expect(200)).body.id).toBe(held.id);
    });

    it('keeps a resolved predecessor valid for its amendment only while the disputed set stays unchanged', async () => {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: REVIEWS });
      const other = await conflicting(s);
      await resolveSource(s, [other], s);
      const next = await amended(s);
      for (const id of Object.keys(REVIEWS)) await review(next, id, 'accepted-as-evidence');
      const fresh = evaluationDtoSchema.parse((await assess(next).expect(201)).body);
      expect(fresh).toMatchObject({ current: true, disposition: 'evaluated' });
      await conflicting(s, 'Another copy of a predecessor with conflicting content.');
      const path = `/api/v1/evaluation-results/${fresh.results.find((r) => r.outcome === 'shown')!.id}/clinician-decisions`;
      expect((await lab.api().get(path).set(bearer(s.uploader.token)).expect(200)).body.basis).toEqual(['not-current']);
      expect((await assess(next).expect(201)).body).toMatchObject({ current: true, holdCode: 'source-conflict' });
    });

    it('plans again on what changed between the plan and the insert (a review that landed meanwhile is used, and the assessment is not stored on the old one)', async () => {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: { 'syn-finding-a': 'accepted-as-evidence' } });
      const repo = app.get(LedgerRecordsRepository);
      const original = repo.insertEvaluation.bind(repo);
      let calls = 0;
      const spy = jest.spyOn(repo, 'insertEvaluation').mockImplementation(async (...args) => {
        calls++;
        // After the plan (finding b still unreviewed) and before the insert, the second person accepts finding b.
        if (calls === 1) await review(s, 'syn-finding-b', 'accepted-as-evidence');
        return original(...args);
      });
      try {
        const outcome = await app.get(EvaluationsService).assessStructured({ sub: 'syn-system', tenantId: lab.tenant, roles: [] }, s.reportId);
        expect(calls).toBe(2);
        expect(outcome.evaluation).toMatchObject({ disposition: 'evaluated', holdCode: null });
      } finally {
        spy.mockRestore();
      }
      const [row] = await lab.row<{ n: number }>("SELECT count(*)::int AS n FROM evaluations WHERE report_id = $1 AND disposition = 'held'", [s.reportId]);
      expect(row!.n).toBe(0);
    });

    it('plans again when a source resolution landed meanwhile (the conflict it was held for is settled, so the hold changes)', async () => {
      const first = await prepare({ a: '*1/*1' }, { reviews: { 'syn-finding-a': 'accepted-as-evidence' } });
      const second = await prepare({ a: '*1/*1' }, { same: first, mutate: (pkg) => (pkg.report.limitations = ['A changed source at the same laboratory revision.']) });
      const repo = app.get(LedgerRecordsRepository);
      const original = repo.insertEvaluation.bind(repo);
      let calls = 0;
      const spy = jest.spyOn(repo, 'insertEvaluation').mockImplementation(async (...args) => {
        calls++;
        // After the plan (the two sources conflict) and before the insert, the second person chooses the second source.
        if (calls === 1)
          await lab
            .api()
            .post(`/api/v1/reports/${second.reportId}/structured-preview/source-resolution`)
            .set(bearer(second.reviewer.token))
            .send({
              requestId: randomUUID(),
              patientId: second.binding.patientId,
              laboratoryId: second.laboratoryId,
              seriesId: 'syn-series-1',
              revision: 1,
              revisionIds: [first.revisionId, second.revisionId],
              outcome: 'use-revision',
              chosenRevisionId: second.revisionId,
              reasonCode: 'verified-against-laboratory',
            })
            .expect(201);
        return original(...args);
      });
      try {
        const outcome = await app.get(EvaluationsService).assessStructured({ sub: 'syn-system', tenantId: lab.tenant, roles: [] }, second.reportId);
        expect(calls).toBe(2);
        // Planned as a conflict, stored on what the ledger held at the lock: the chosen source, whose findings no one has reviewed yet.
        expect(outcome.evaluation).toMatchObject({ disposition: 'held', holdCode: 'findings-not-reviewed' });
      } finally {
        spy.mockRestore();
      }
      expect(await lab.count('evaluations', "report_id = $1 AND hold_code = 'source-conflict'", [second.reportId])).toBe(0);
    });

    it('gives up when the evidence keeps changing, and stores nothing', async () => {
      const s = await prepare({ a: '*1/*1', b: '*3/*3' }, { reviews: { 'syn-finding-a': 'accepted-as-evidence' } });
      const repo = app.get(LedgerRecordsRepository);
      const original = repo.insertEvaluation.bind(repo);
      let calls = 0;
      const spy = jest.spyOn(repo, 'insertEvaluation').mockImplementation(async (...args) => {
        calls++;
        await review(s, 'syn-finding-b', calls % 2 === 1 ? 'held' : 'accepted-as-evidence');
        return original(...args);
      });
      try {
        await expect(app.get(EvaluationsService).assessStructured({ sub: 'syn-system', tenantId: lab.tenant, roles: [] }, s.reportId)).rejects.toBeInstanceOf(
          StructuredBasisChangedError,
        );
        expect(calls).toBe(3);
      } finally {
        spy.mockRestore();
      }
      expect(await lab.count('evaluations', 'report_id = $1', [s.reportId])).toBe(0);
    });
  });

  it('is controlled: with the switch off the same route is shut (the default app has no assessment route open)', async () => {
    const off = await createTestApp({ postgresUrl: db.appUrl, ownerUrl: db.adminUrl });
    try {
      const offLab = new LabPipeline(off, db.adminUrl, lab.tenant);
      const who = await offLab.person('clinician', ['clinician', 'reviewer']);
      const res = await offLab.api().post(`/api/v1/reports/${ID}/structured-assessment`).set(bearer(who.token)).send({});
      expect(res.status).toBe(503);
      expect(res.body.error.code).not.toBe('NOT_FOUND');
      const read = await offLab.api().get(`/api/v1/evaluations/${ID}`).set(bearer(who.token));
      expect({ status: read.status, code: read.body.error.code }).toEqual({ status: 503, code: 'PIPELINE_DISABLED' });
    } finally {
      await off.close();
    }
  });
});
