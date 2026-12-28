import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { BUNDLED_DRUG_LIST } from '@telesphoros/shared-types/drug-list-data';
import { createTestApp, usingPostgres } from './helpers/app';
import { createEphemeralDatabase, type EphemeralDatabase } from './helpers/database';
import { fixturePdf, LabPipeline, type Person } from './helpers/lab-pipeline';
import { bearer } from './helpers/tokens';

/**
 * What the API answers about the results of a merged patient: which patient id each evaluation, decision history, decision and linked
 * follow-up carries once patient `gone` was merged into patient `kept`. A merge rewrites no row, so every record keeps the patient it was
 * written for. The patient page must read these answers; it is tested against them in the frontend. Synthetic data only.
 */
(usingPostgres() ? describe : describe.skip)('the results of a merged patient, as the API answers them', () => {
  let db: EphemeralDatabase;
  let app: NestExpressApplication;
  let lab: LabPipeline;
  beforeAll(async () => {
    db = await createEphemeralDatabase();
    app = await createTestApp({ labReportPipeline: true, postgresUrl: db.appUrl, medicationWrites: 'enabled', followupWrites: 'enabled' });
  }, 60_000);
  beforeEach(() => {
    lab = new LabPipeline(app, db.adminUrl);
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const get = async (who: Person, path: string): Promise<Json> => (await lab.api().get(`/api/v1${path}`).set(bearer(who.token)).expect(200)).body;
  const post = (who: Person, path: string, body: object) => lab.api().post(`/api/v1${path}`).set(bearer(who.token)).send(body);
  const reason = (res: { body: Json }) => res.body.error?.details?.[0]?.reason;

  /** Two patients, each with one evaluated report; `gone` is then merged into `kept` by two different people. `other` is never merged. */
  async function mergedPair() {
    const [c1, c2, reviewer] = [await lab.person('clin-one', ['clinician']), await lab.person('clin-two', ['clinician']), await lab.person('rev', ['reviewer'])];
    const evaluated = async () => {
      const s = await lab.reviewedCapture(fixturePdf('D01'), { clinician: c1, reviewer });
      const evaluation: Json = (await lab.evaluate(c1, s.reportId, { captureId: s.captureId, acceptanceId: s.acceptanceId }).expect(201)).body;
      return { patientId: s.patientId, evaluation, result: evaluation.results.find((r: Json) => r.outcome === 'shown') as Json };
    };
    const [kept, gone, other] = [await evaluated(), await evaluated(), await evaluated()];
    const proposal = await post(c1, '/patient-merges', { kind: 'merge', sourcePatientId: gone.patientId, targetPatientId: kept.patientId, reasonCode: 'entered-twice' }).expect(
      201,
    );
    await post(c2, `/patient-merges/${proposal.body.id}/decision`, { decision: 'approved' }).expect(201);
    return { c1, kept, gone, other };
  }
  const decision = (evaluationId: string, patientId: string) => ({
    requestId: randomUUID(),
    evaluationId,
    patientId,
    entryKind: 'decision',
    previousEntryId: null,
    response: 'accepted',
  });

  it('lists both evaluations from either patient, each under the patient it was made for, and never an unrelated patient’s', async () => {
    const { c1, kept, gone, other } = await mergedPair();
    for (const asked of [kept.patientId, gone.patientId]) {
      const { data, meta } = await get(c1, `/evaluations?patientId=${asked}&page=1&pageSize=10`);
      expect(meta.total).toBe(2);
      expect(Object.fromEntries(data.map((e: Json) => [e.id, e.patientId]))).toEqual({ [kept.evaluation.id]: kept.patientId, [gone.evaluation.id]: gone.patientId });
    }
    // Control: the unrelated patient has only their own.
    const alone = await get(c1, `/evaluations?patientId=${other.patientId}&page=1&pageSize=10`);
    expect(alone.data.map((e: Json) => e.id)).toEqual([other.evaluation.id]);
  });

  it('shows the merged-away patient’s results on the surviving patient’s genomic profile', async () => {
    const { c1, kept, gone } = await mergedPair();
    const profile = await get(c1, `/patients/${kept.patientId}/genomic-profile`);
    expect(profile.patientId).toBe(kept.patientId);
    expect(JSON.stringify(profile)).toContain(gone.evaluation.id);
  });

  it('answers a decision history under the evaluation’s own patient, and takes a decision only under that id', async () => {
    const { c1, kept, gone } = await mergedPair();
    const path = `/evaluation-results/${gone.result.id}/clinician-decisions`;
    expect(await get(c1, path)).toMatchObject({ resultId: gone.result.id, evaluationId: gone.evaluation.id, patientId: gone.patientId, basis: ['active'], entries: [] });
    // The surviving patient's id is refused, though the two read as one.
    expect(reason(await post(c1, path, decision(gone.evaluation.id, kept.patientId)).expect(409))).toBe('decision-binding-mismatch');
    const saved = await post(c1, path, decision(gone.evaluation.id, gone.patientId)).expect(201);
    expect(saved.body.patientId).toBe(gone.patientId);
    expect((await get(c1, path)).entries).toEqual([expect.objectContaining({ id: saved.body.id, patientId: gone.patientId })]);
  });

  it('links a follow-up only to a decision kept under the same record, on either side of the merge', async () => {
    const { c1, kept, gone } = await mergedPair();
    const decide = async (of: typeof kept) =>
      (await post(c1, `/evaluation-results/${of.result.id}/clinician-decisions`, decision(of.evaluation.id, of.patientId)).expect(201)).body.id as string;
    const decisions = { kept: await decide(kept), gone: await decide(gone) };
    for (const [page, own, foreign] of [
      [kept, decisions.kept, decisions.gone],
      [gone, decisions.gone, decisions.kept],
    ] as const) {
      const medication = (
        await post(c1, `/patients/${page.patientId}/medications`, {
          requestId: randomUUID(),
          rxcui: BUNDLED_DRUG_LIST!.entries[0]!.rxcui,
          listVersion: BUNDLED_DRUG_LIST!.version,
          status: 'active',
          source: 'patient-reported',
          startMonth: '2026-01',
        }).expect(201)
      ).body.id as string;
      const followup = (decisionId: string | null) =>
        post(c1, `/patients/${page.patientId}/followups`, {
          requestId: randomUUID(),
          action: 'schedule',
          medicationId: medication,
          decisionId,
          assessment: null,
          note: 'Synthetic follow-up',
          next: { date: '2099-01-01', timezone: 'America/Puerto_Rico', assignee: c1.sub },
        });
      await followup(foreign).expect(400);
      // Controls: the same follow-up is taken with the record's own decision, and with none, which is what the page says to do instead.
      await followup(own).expect(201);
      await followup(null).expect(201);
    }
  });

  it('keeps a medication under the patient it was written for: the merged-away patient’s is not listed on the surviving one', async () => {
    const { c1, kept, gone } = await mergedPair();
    const medication = await post(c1, `/patients/${gone.patientId}/medications`, {
      requestId: randomUUID(),
      rxcui: BUNDLED_DRUG_LIST!.entries[0]!.rxcui,
      listVersion: BUNDLED_DRUG_LIST!.version,
      status: 'active',
      source: 'patient-reported',
      startMonth: '2026-01',
    }).expect(201);
    expect((await get(c1, `/patients/${gone.patientId}/medications`)).items.map((m: Json) => m.id)).toEqual([medication.body.id]);
    expect((await get(c1, `/patients/${kept.patientId}/medications`)).items).toEqual([]);
  });
});
