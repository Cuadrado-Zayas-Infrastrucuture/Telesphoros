import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { bindTenant } from '../../backend/test/helpers/tenant-binding';
import { REPORTS_BUCKET, TENANT_A, TENANT_B, createFixture, s3Client, seedReport, startWorker, until, type Fixture, type WorkerProcess } from './support';
import type { S3Client } from '@aws-sdk/client-s3';
import { holdSettlements } from './settlement-gate';
import { disposeFixtures } from '../../backend/test/helpers/fixture-cleanup';

// The built worker process on its own: the outbox relay, the scheduler, the claim loop and the two consumers, with nothing but the environment to configure it.
let f: Fixture;
let s3: S3Client;
let started: WorkerProcess[] = [];
beforeAll(async () => {
  f = await createFixture();
  s3 = await s3Client();
});
afterAll(async () => f.close());
afterEach(async () => {
  for (const w of started) {
    w.child.kill('SIGKILL');
    await w.exited;
  }
  started = [];
});

const worker = (env: Record<string, string> = {}, options: { withoutBucket?: boolean } = {}) => {
  const w = startWorker(f.db, {
    ...(options.withoutBucket ? {} : { REPORTS_BUCKET }),
    S3_ENDPOINT: process.env.TEST_S3_ENDPOINT!,
    S3_FORCE_PATH_STYLE: 'true',
    AWS_REGION: 'us-east-2',
    AWS_ACCESS_KEY_ID: 'synthetic',
    AWS_SECRET_ACCESS_KEY: 'synthetic',
    WORKER_TEST_JOBS: 'no',
    WORKER_RELAY_SECONDS: '1',
    WORKER_SCHEDULE_TICK_SECONDS: '5',
    ...env,
  });
  started.push(w);
  return w;
};
const commitEvent = async (tenant: string, reportId: string) => {
  const c = new Client({ connectionString: f.db.appUrl });
  await c.connect();
  try {
    await c.query('BEGIN');
    await bindTenant(c, f.db.appUrl, tenant);
    await c.query(`SELECT outbox_append('report.file-committed', $1)`, [reportId]);
    await c.query('COMMIT');
  } finally {
    await c.end();
  }
};

type UploadJob = { report_id: string; state: string; last_error_code: string | null };
const jobsFor = (reportIds: string[]) =>
  f.admin
    .query<UploadJob>(
      `SELECT payload ->> 'reportId' AS report_id, state, last_error_code FROM jobs
   WHERE tenant_id = $1 AND type = 'files.verify-stored' AND payload ->> 'reportId' = ANY($2::text[]) ORDER BY seq`,
      [TENANT_A, reportIds],
    )
    .then((r) => r.rows);
// The verification row commits before the runner's separate job-settlement call.
const finishedJobs = (read: () => Promise<UploadJob[]>) =>
  until('both upload verification jobs to settle', async () => {
    const jobs = await read();
    return jobs.length === 2 && jobs.every((job) => ['succeeded', 'dead', 'cancelled'].includes(job.state)) ? jobs : undefined;
  });

describe('the worker process with the consumers', () => {
  it("relays a committed upload's event into a job and re-checks the stored file with nothing else to start it", async () => {
    const good = await seedReport(f, s3, TENANT_A);
    const bad = await seedReport(f, s3, TENANT_A, { claim: { sha256: 'f'.repeat(64) } });
    await commitEvent(TENANT_A, good.reportId);
    await commitEvent(TENANT_A, bad.reportId);
    const w = worker({ WORKER_ID: 'consumers-1' });
    const rows = (id: string) => f.admin.query('SELECT outcome, reason FROM file_verifications WHERE tenant_id = $1 AND report_id = $2', [TENANT_A, id]).then((r) => r.rows);
    await until('both files to be checked', async () => (await rows(good.reportId)).length > 0 && (await rows(bad.reportId)).length > 0);
    expect(await rows(good.reportId)).toEqual([{ outcome: 'ok', reason: null }]);
    expect(await rows(bad.reportId)).toEqual([{ outcome: 'changed', reason: 'hash-mismatch' }]);
    const jobs = await finishedJobs(() => jobsFor([good.reportId, bad.reportId]));
    expect(jobs).toEqual(
      expect.arrayContaining([
        { report_id: good.reportId, state: 'succeeded', last_error_code: null },
        { report_id: bad.reportId, state: 'dead', last_error_code: 'file-changed' },
      ]),
    );
    expect(w.output()).not.toContain(good.key);
    expect(w.output()).not.toContain(bad.reportId);
  });

  it('does its work with nowhere to write: TMPDIR and HOME point at nothing, as on a task with a read-only root and no volume', async () => {
    const nowhere = join(tmpdir(), `worker-no-such-directory-${process.pid}`); // never created
    expect(existsSync(nowhere)).toBe(false);
    await f.admin.query(`INSERT INTO job_schedules (type, interval_seconds) VALUES ('uploads.sweep', 3600) ON CONFLICT DO NOTHING`);
    const good = await seedReport(f, s3, TENANT_A);
    const bad = await seedReport(f, s3, TENANT_A, { claim: { sha256: 'f'.repeat(64) } });
    await commitEvent(TENANT_A, good.reportId);
    await commitEvent(TENANT_A, bad.reportId);
    const w = worker({ WORKER_ID: 'consumers-nowhere', TMPDIR: nowhere, HOME: nowhere });
    const rows = (id: string) => f.admin.query('SELECT outcome, reason FROM file_verifications WHERE tenant_id = $1 AND report_id = $2', [TENANT_A, id]).then((r) => r.rows);
    await until('both files to be checked', async () => (await rows(good.reportId)).length > 0 && (await rows(bad.reportId)).length > 0);
    expect(await rows(good.reportId)).toEqual([{ outcome: 'ok', reason: null }]);
    expect(await rows(bad.reportId)).toEqual([{ outcome: 'changed', reason: 'hash-mismatch' }]);
    await finishedJobs(() => jobsFor([good.reportId, bad.reportId]));
    // The scheduled sweep ran on this worker too (the same jobs as above, but this worker's own attempts).
    await until(
      'this worker to complete a sweep',
      async () =>
        (
          await f.admin.query(
            `SELECT count(*)::int AS n FROM job_attempts a JOIN jobs j ON j.id = a.job_id WHERE a.worker_id LIKE 'consumers-nowhere#%' AND j.type = 'uploads.sweep' AND a.outcome = 'succeeded'`,
          )
        ).rows[0].n >= 1,
    );
    expect(w.output()).not.toMatch(/ENOENT|EROFS|EACCES|EPERM|ENOSPC/);
    expect(existsSync(nowhere)).toBe(false); // nothing created it either
  }, 40_000);

  it('waits for terminal jobs when verification has committed but settlement is held', async () => {
    const good = await seedReport(f, s3, TENANT_A);
    const bad = await seedReport(f, s3, TENANT_A, { claim: { sha256: 'e'.repeat(64) } });
    const gate = await holdSettlements(f);
    const errors: unknown[] = [];
    try {
      await commitEvent(TENANT_A, good.reportId);
      await commitEvent(TENANT_A, bad.reportId);
      worker({ WORKER_ID: 'consumers-held' });
      await until('both terminal updates to reach the settlement gate', async () => (await gate.blocked()) === 2);
      const verifications = (
        await f.admin.query('SELECT report_id, outcome, reason FROM file_verifications WHERE tenant_id = $1 AND report_id = ANY($2::uuid[])', [
          TENANT_A,
          [good.reportId, bad.reportId],
        ])
      ).rows;
      expect(verifications).toEqual(
        expect.arrayContaining([
          { report_id: good.reportId, outcome: 'ok', reason: null },
          { report_id: bad.reportId, outcome: 'changed', reason: 'hash-mismatch' },
        ]),
      );
      let observedHeld = false;
      const jobs = await finishedJobs(async () => {
        const snapshot = await jobsFor([good.reportId, bad.reportId]);
        if (!observedHeld) {
          expect(snapshot).toEqual([
            { report_id: good.reportId, state: 'running', last_error_code: null },
            { report_id: bad.reportId, state: 'running', last_error_code: null },
          ]);
          observedHeld = true;
          // Release only AFTER capturing the real nonterminal snapshot. Returning that
          // snapshot without another observation must fail the assertions below.
          await gate.release();
        }
        return snapshot;
      });
      expect(observedHeld).toBe(true);
      expect(jobs).toEqual([
        { report_id: good.reportId, state: 'succeeded', last_error_code: null },
        { report_id: bad.reportId, state: 'dead', last_error_code: 'file-changed' },
      ]);
    } catch (error) {
      errors.push(error);
      throw error;
    } finally {
      await disposeFixtures([gate.close], errors);
    }
  });

  it("runs the scheduled sweep for every active organization from the migration's own schedule, once per slot", async () => {
    await f.admin.query(`INSERT INTO job_schedules (type, interval_seconds) VALUES ('uploads.sweep', 3600) ON CONFLICT DO NOTHING`);
    // job_schedule_tick keys each sweep 'slot-' || floor(epoch / interval) by the worker's clock. Reading the database's own slot in the same
    // statement as the jobs tells a slot boundary crossed during the test (a new slot, one sweep per organization) from a second enqueue in
    // one slot. A bare count cannot: nightly run 43572345301 crossed 08:00 UTC during the wait and counted 4 sweeps where 2 were expected.
    type Sweep = { id: string; tenant: string; key: string; by: string; state: string };
    const snapshot = async () =>
      (
        await f.admin.query<{ slot: string; sweeps: Sweep[] }>(
          `SELECT floor(extract(epoch FROM now()) / s.interval_seconds)::bigint::text AS slot,
                  coalesce(json_agg(json_build_object('id', j.id, 'tenant', j.tenant_id, 'key', j.idempotency_key, 'by', j.requested_by, 'state', j.state)
                    ORDER BY j.seq) FILTER (WHERE j.id IS NOT NULL), '[]') AS sweeps
             FROM job_schedules s LEFT JOIN jobs j ON j.type = s.type
            WHERE s.type = 'uploads.sweep'
            GROUP BY s.interval_seconds`,
        )
      ).rows[0]!;
    const slotOf = (key: string) => Number(/^slot-(\d+)$/.exec(key)?.[1] ?? Number.NaN);
    worker({ WORKER_ID: 'consumers-2' });
    // The earlier tests' sweeps are in the table too, perhaps for an earlier slot: wait for the slot the database is in now, and for its sweeps to run.
    const settled = await until('the current slot to hold a succeeded sweep for each organization', async () => {
      const s = await snapshot();
      const current = s.sweeps.filter((j) => j.key === `slot-${s.slot}`);
      return current.length > 0 && current.every((j) => j.state === 'succeeded') ? s : undefined;
    });
    await new Promise((r) => setTimeout(r, 6_500)); // at least one more tick of this worker (every 5 s)
    const last = await snapshot();
    // Every slot holds exactly one sweep per active organization (none for the suspended one), every sweep is the scheduler's, and every key names a slot that has begun.
    const slots: Record<string, string[]> = {};
    for (const j of last.sweeps) (slots[j.key] ??= []).push(j.tenant);
    for (const tenants of Object.values(slots)) tenants.sort();
    expect(slots).toEqual(Object.fromEntries(Object.keys(slots).map((key) => [key, [TENANT_A, TENANT_B].sort()])));
    expect(last.sweeps.map((j) => j.by)).toEqual(last.sweeps.map(() => 'system:scheduler'));
    expect(last.sweeps.map((j) => j.key).filter((key) => !(slotOf(key) <= Number(last.slot)))).toEqual([]);
    // Another tick in the same slot adds nothing. A boundary crossed during the wait adds sweeps only for the slots after it.
    const added = last.sweeps.filter((j) => !settled.sweeps.some((s) => s.id === j.id));
    if (last.slot === settled.slot) expect(added).toEqual([]);
    else expect(added.map((j) => j.key).filter((key) => !(slotOf(key) > Number(settled.slot)))).toEqual([]);
  }, 30_000);

  it('does not register the file jobs without a bucket (outside production), says so, and still runs the sweep', async () => {
    const w = worker({ WORKER_ID: 'consumers-3' }, { withoutBucket: true });
    await until('the worker to say so', async () => w.output().includes('job-types-disabled') && w.output().includes('worker-started'));
    expect(w.output()).toContain('no-reports-bucket');
    expect(w.output()).not.toContain('worker failed to start');
  });
});
