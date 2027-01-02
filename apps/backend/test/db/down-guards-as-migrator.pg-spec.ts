import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { enqueueJob, evaluationRequest } from '@telesphoros/jobs';
import { EvaluationRequestsService } from '../../src/lab-reports/evaluation-requests.service';
import { EvaluationRequestsRepository } from '../../src/storage/postgres/evaluation-requests.repository';
import { PostgresLedgerRecordsRepository } from '../../src/storage/postgres/ledger-records.repository';
import { PostgresPatientFollowupsRepository } from '../../src/storage/postgres/patient-followups.repository';
import { insertMedication, PostgresPatientMedicationsRepository } from '../../src/storage/postgres/patient-medications.repository';
import { PostgresPatientDemographicsRepository } from '../../src/storage/postgres/patient-demographics.repository';
import { sealField } from '../../src/patient-demographics/identity-crypto';
import { PostgresResultRendersRepository } from '../../src/storage/postgres/result-renders';
import { migrateDown, migrateUp } from '../../src/db/migrator';
import { provisionLogins, type SecretStore } from '../../src/db/provision-logins';
import { pgClientConfig } from '../../src/db/tls';
import { adminUrl, withAdmin } from '../helpers/database';
import { acceptanceFor, captureFor, evaluationFor, forgetProvenance, seedLabReport } from '../helpers/ledger-fixtures';
import { revertAbove, revertThrough } from '../helpers/migration-history';
import { grantRow, restrictionRow, termsRow, validationRow, withdrawalRow, writeUseRecord } from '../helpers/use-eligibility-fixtures';
import { TestDatabase } from '../helpers/tenant-pass';

/**
 * The "refuse to drop populated data" guards in the down migrations, run as the login an operator really uses: `telesphoros_migrator`, which owns
 * the tables, is NOT a superuser and does NOT bypass row-level security. A table with FORCE ROW LEVEL SECURITY and policies for other roles only shows
 * that login no rows, so a guard that just asks `EXISTS (SELECT 1 FROM that_table)` answers "empty" and the down drops the data without the refusal.
 * Every other down test runs as the cluster superuser, which sees every row; that is why this was never noticed.
 */
jest.setTimeout(240_000);

class MemoryStore implements SecretStore {
  values = new Map<string, string>();
  async get(id: string) {
    return this.values.get(id);
  }
  async put(id: string, value: string) {
    this.values.set(id, value);
  }
}

interface Fixture {
  admin: string;
  /** The application login's URL (what the API connects with). */
  app: string;
  migrator: Client;
  drop: () => Promise<void>;
}

const tenant = 'syn-down-guard';
const hash = 'a'.repeat(64);

async function fixture(): Promise<Fixture> {
  const tag = randomBytes(4).toString('hex');
  const database = `test_dg_${tag}`;
  const names = { app: `dg_app_${tag}`, verifier: `dg_ver_${tag}`, migrator: `dg_mig_${tag}`, worker: `dg_wrk_${tag}`, issuer: `dg_iss_${tag}` };
  await withAdmin(adminUrl(), (c) => c.query(`CREATE DATABASE ${database}`));
  const base = new URL(adminUrl());
  const admin = new URL(base);
  admin.pathname = `/${database}`;
  const store = new MemoryStore();
  let migrator: Client | undefined;
  const drop = async () => {
    await migrator?.end().catch(() => undefined);
    await withAdmin(adminUrl(), async (c) => {
      await c.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
      for (const name of Object.values(names)) await c.query(`DROP ROLE IF EXISTS ${name}`);
    });
  };
  try {
    await provisionLogins({
      adminUrl: admin.toString(),
      tls: 'disable',
      target: { host: base.hostname, port: Number(base.port) },
      secrets: { app: 'a', verifier: 'v', migrator: 'm', worker: 'w' },
      store,
      names,
    });
    migrator = new Client(pgClientConfig(store.values.get('m')!, 'disable'));
    await migrator.connect();
    await migrateUp(migrator);
    return { admin: admin.toString(), app: store.values.get('a')!, migrator, drop };
  } catch (error) {
    await drop();
    throw error;
  }
}

const patient = async (c: Client, withRequest = false) =>
  (
    await c.query(`INSERT INTO patients (tenant_id, created_by, label, creation_request_id, creation_request_hash) VALUES ($1, 'syn-author', $2, $3, $4) RETURNING id`, [
      tenant,
      `SYN-${randomUUID()}`,
      withRequest ? randomUUID() : null,
      withRequest ? hash : null,
    ])
  ).rows[0].id as string;

const report = async (c: Client, patientId: string, columns = '', values: unknown[] = []) =>
  (
    await c.query(
      `INSERT INTO reports (tenant_id, created_by, patient_id, type, original_filename, size_bytes${columns}) VALUES ($1, 'syn-author', $2, 'structured', 'p.json', 1${values.map((_, i) => `, $${i + 3}`).join('')}) RETURNING id`,
      [tenant, patientId, ...values],
    )
  ).rows[0].id as string;

interface GuardCase {
  anchor: string;
  /** The session setting that allows the drop on purpose. */
  allow: string;
  refusal: RegExp;
  populate: (c: Client, f: Fixture) => Promise<void>;
}

const cases: GuardCase[] = [
  {
    anchor: 'agentic_explain_runs',
    allow: 'telesphoros.allow_runs_drop',
    refusal: /Refusing to drop agentic_explain_runs/,
    populate: async (c) => {
      await c.query(
        `INSERT INTO public.agentic_explain_runs (tenant_id, requester_ref, key_hash, tuple_digest, harness_version, state, mono_at, deadline_at)
         VALUES ($1, 'syn-author', $2, $3, $2, 'admitted', 1, clock_timestamp() + interval '1 minute')`,
        [tenant, `sha256:${hash}`, `hmac-sha256:${hash}`],
      );
    },
  },
  {
    anchor: 'agentic_explain_receipts',
    allow: 'telesphoros.allow_receipts_drop',
    refusal: /Refusing to drop agentic_explain_receipts/,
    populate: async (c) => {
      await c.query(
        `INSERT INTO public.agentic_explain_receipts (tenant_id, run_id, requester_ref, task, terminal_state, reason_code, harness_version, evidence_digest, slots, model_calls, input_units, generated_units, usage_state)
         VALUES ($1, 'run-down-guard', 'syn-author', 'pgx.explain.v1', 'held', 'NOT_ELIGIBLE', $2, $3, 0, 0, 0, 0, 'known')`,
        [tenant, `sha256:${hash}`, `hmac-sha256:${hash}`],
      );
    },
  },
  {
    anchor: 'report_evidence',
    allow: 'telesphoros.allow_audit_drop',
    refusal: /Refusing to drop report evidence columns that hold data/,
    populate: async (c) => {
      await report(c, await patient(c), ', upload_requested_by', ['syn-author']);
    },
  },
  {
    anchor: 'report_creation_requests',
    allow: 'telesphoros.allow_report_retry_drop',
    refusal: /Refusing to drop populated/,
    populate: async (c) => {
      await report(c, await patient(c), ', creation_request_id, creation_request_hash', [randomUUID(), hash]);
    },
  },
  {
    anchor: 'upload_attempts',
    allow: 'telesphoros.allow_upload_attempt_drop',
    refusal: /Refusing to drop populated upload attempts/,
    populate: async (c) => {
      const patientId = await patient(c);
      const reportId = await report(c, patientId);
      const run = randomUUID();
      await c.query('INSERT INTO report_upload_runs (run_id, tenant_id) VALUES ($1, $2)', [run, tenant]);
      await c.query(
        `INSERT INTO report_upload_attempts (request_id, run_id, tenant_id, report_id, patient_id, principal, revision, declaration_revision, type, size_bytes, content_type, sha256, storage_key, state, lease_until)
         VALUES ($1, $2, $3, $4, $5, 'syn-author', $6, $7, 'structured', 1, 'application/json', $8, $9, 'declared', now() + interval '1 hour')`,
        [randomUUID(), run, tenant, reportId, patientId, randomUUID(), randomUUID(), 'b'.repeat(64), `k/${randomUUID()}`],
      );
    },
  },
  {
    anchor: 'patient_creation_requests',
    allow: 'telesphoros.allow_patient_retry_drop',
    refusal: /Refusing to drop populated patient creation retry identities/,
    populate: async (c) => {
      await patient(c, true);
    },
  },
  {
    anchor: 'identifier_creation_requests',
    allow: 'telesphoros.allow_identifier_retry_drop',
    refusal: /Refusing to drop populated identifier creation retry identities/,
    populate: async (c) => {
      await c.query(
        `INSERT INTO patient_identifiers (tenant_id, patient_id, system, value_digest, created_by, creation_request_id, creation_request_hash)
         VALUES ($1, $2, 'mrn', decode($3, 'hex'), 'syn-author', $4, $5)`,
        [tenant, await patient(c), 'c'.repeat(64), randomUUID(), hash],
      );
    },
  },
  {
    anchor: 'capture_decision_requests',
    allow: 'telesphoros.allow_capture_decision_retry_drop',
    refusal: /Refusing to drop populated capture decision retry identities/,
    // A ledger record: written the way the API writes it, through the application login.
    populate: async (_c, f) => {
      const database = new TestDatabase({ url: f.app, ssl: 'disable' });
      try {
        const repo = new PostgresLedgerRecordsRepository(database);
        const report = await seedLabReport(f.admin, tenant);
        const capture = captureFor(report);
        const stored = await repo.insertCapture(tenant, report.uploader, capture);
        const hash = createHash('sha256').update('request').digest('hex');
        await repo.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture, { request: { id: randomUUID(), hash } }));
      } finally {
        await database.onModuleDestroy();
      }
    },
  },
  {
    anchor: 'dispute_creation_requests',
    allow: 'telesphoros.allow_dispute_retry_drop',
    refusal: /Refusing to drop populated dispute creation retry identities/,
    // A ledger record: written the way the API writes it, through the application login.
    populate: async (_c, f) => {
      const database = new TestDatabase({ url: f.app, ssl: 'disable' });
      try {
        await new PostgresLedgerRecordsRepository(database).raiseDispute(tenant, 'syn-reviewer', {
          guidelineId: 'syn-guideline',
          guidelineVersion: '1',
          guidelineContentSha256: 'c'.repeat(64),
          locator: { table: 'recommendations', row: 'r1' },
          note: 'reads wrongly',
          request: { id: randomUUID(), hash: createHash('sha256').update('dispute').digest('hex') },
        });
      } finally {
        await database.onModuleDestroy();
      }
    },
  },
];

/** Whether each of these tables that still exists is FORCE ROW LEVEL SECURITY (a table a rollback has removed is not asked about). */
const stillForced = async (c: Client) =>
  (
    await c.query<{ relname: string; f: boolean }>(
      `SELECT relname, relforcerowsecurity AS f FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('reports', 'patients', 'patient_identifiers', 'capture_acceptances', 'cell_disputes') ORDER BY 1`,
    )
  ).rows;

const setting = (c: Client, name: string, value: string) => c.query('SELECT set_config($1, $2, false)', [name, value]);
const AUDIT = 'telesphoros.allow_audit_drop';

/**
 * The audit migrations (0005 to 0009, 0020, 0021) refuse unconditionally unless `allow_audit_drop` is set, and 0010's own guard uses the same setting.
 * So everything ABOVE the migration under test is reverted first with that setting on, then it is switched off and the migration under test is reverted alone.
 */
async function revertAboveThenSwitchOff(c: Client, anchor: string): Promise<void> {
  const above = revertAbove(anchor);
  await setting(c, AUDIT, 'yes');
  expect(await migrateDown(c, above.steps)).toEqual(above.reverted);
  await setting(c, AUDIT, '');
}

describe('down-migration guards, run as the migrator login (owner of the tables, no BYPASSRLS)', () => {
  it('round-trips empty H1 storage as the restricted migration login', async () => {
    const f = await fixture();
    try {
      expect((await f.migrator.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
      const through = revertThrough('evaluation_requests');
      expect(await migrateDown(f.migrator, through.steps)).toEqual(through.reverted);
      expect(await migrateUp(f.migrator)).toEqual([...through.reverted].reverse());
      expect((await stillForced(f.migrator)).every((t) => t.f)).toBe(true);
    } finally {
      await f.drop();
    }
  });

  it.each(['request', 'orphan job'] as const)('refuses H1 %s data as the restricted migrator and restores forced RLS', async (kind) => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const report = await seedLabReport(f.admin, tenant);
      const actor = 'syn-h1-clinician';
      const ledger = new PostgresLedgerRecordsRepository(connection);
      await withAdmin(f.admin, (c) =>
        c.query(`INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,$2,'active',ARRAY['clinician'],'syn-test')`, [tenant, actor]),
      );
      if (kind === 'request') {
        const capture = captureFor(report);
        const stored = await ledger.insertCapture(tenant, report.uploader, capture);
        const acceptance = await ledger.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture));
        await ledger.insertPatientDecision(tenant, 'syn-verifier', {
          reportId: report.reportId,
          expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
          decision: 'verified',
          method: 'person-confirmed',
          basisCode: 'no-identifier-on-report',
        });
        const service = new EvaluationRequestsService(new EvaluationRequestsRepository(connection), {
          version: 'evaluation-execution-profile/1',
          codeArtifactSha256: hash,
          executionManifestSha256: hash,
          knowledgeSetId: hash,
          recordingsSha256: hash,
        });
        const principal = { tenantId: tenant, sub: actor, roles: ['clinician' as const] };
        const token = randomBytes(32).toString('hex');
        await withAdmin(f.admin, async (c) => {
          const issued = (await c.query("SELECT * FROM tenant_capability_issue_current($1,$2,'request',$3,NULL)", [tenant, actor, createHash('sha256').update(token).digest()]))
            .rows[0];
          expect(issued.refusal).toBeNull();
        });
        // Exercise the existing membership lock's capability-present dependencies
        // under its actual non-superuser definer, not an admin-owned test schema.
        await connection.withTenant(
          tenant,
          async (c) => {
            await c.query("SELECT set_config('app.capability',$1,true)", [token]);
            const basis = (await c.query('SELECT evaluation_request_basis($1,$2,$3) AS basis', [report.reportId, stored.record.id, acceptance.record.id])).rows[0].basis;
            expect(basis.patientId).toBe(report.patientId);
          },
          { actor },
        );
        const admitted = await service.admit(principal, { reportId: report.reportId, captureId: stored.record.id, acceptanceId: acceptance.record.id, requestId: randomUUID() });
        await forgetProvenance(f.admin);
        const above = revertAbove('evaluation_requests');
        expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted); // H3 holds no completion yet, so it reverts with the newer ones; then 0050's own guard is under test
        await expect(migrateDown(f.migrator, 1)).rejects.toThrow('Durable evaluation work must be preserved');
        expect(await service.get(principal, admitted.request.id)).toEqual(admitted.request);
      } else {
        await connection.withTenant(tenant, (c) => enqueueJob(c, evaluationRequest, { requestId: randomUUID() }, { idempotencyKey: `evaluation-request:${randomUUID()}` }), {
          actor,
        });
        await forgetProvenance(f.admin);
        const above = revertAbove('evaluation_requests');
        expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
        await expect(migrateDown(f.migrator, 1)).rejects.toThrow('Durable evaluation work must be preserved');
      }
      expect((await f.migrator.query("SELECT version FROM schema_migrations WHERE version='0050'")).rowCount).toBe(1);
      const forced = (
        await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid IN ('evaluation_requests'::regclass,'evaluation_request_completions'::regclass)")
      ).rows;
      expect(forced).toEqual([{ forced: true }, { forced: true }]);
      await withAdmin(f.admin, async (c) => {
        expect((await c.query("SELECT count(*)::int AS n FROM jobs WHERE tenant_id=$1 AND type='evaluations.request'", [tenant])).rows[0].n).toBe(1);
      });
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  it('refuses to revert H3 while a completion exists, as the restricted migrator, and restores forced RLS', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const report = await seedLabReport(f.admin, tenant);
      const actor = 'syn-h3-clinician';
      const ledger = new PostgresLedgerRecordsRepository(connection);
      await withAdmin(f.admin, (c) =>
        c.query(`INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,$2,'active',ARRAY['clinician'],'syn-test')`, [tenant, actor]),
      );
      const capture = captureFor(report);
      const stored = await ledger.insertCapture(tenant, report.uploader, capture);
      const acceptance = await ledger.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture));
      const linked = await ledger.insertPatientDecision(tenant, 'syn-verifier', {
        reportId: report.reportId,
        expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
        decision: 'verified',
        method: 'person-confirmed',
        basisCode: 'no-identifier-on-report',
      });
      const evaluation = await ledger.insertEvaluation(tenant, actor, evaluationFor(report, stored.record.id, acceptance.record.id, { patientLinkDecisionId: linked.record.id }));
      const service = new EvaluationRequestsService(new EvaluationRequestsRepository(connection), {
        version: 'evaluation-execution-profile/1',
        codeArtifactSha256: hash,
        executionManifestSha256: hash,
        knowledgeSetId: hash,
        recordingsSha256: hash,
      });
      const { request } = await service.admit(
        { tenantId: tenant, sub: actor, roles: ['clinician'] },
        { reportId: report.reportId, captureId: stored.record.id, acceptanceId: acceptance.record.id, requestId: randomUUID() },
      );
      // Written past the table's own check, as only the owner could: what is under test is the down migration's refusal, not how the row got there.
      await withAdmin(f.admin, async (c) => {
        await c.query('BEGIN');
        await c.query('SET LOCAL session_replication_role = replica');
        await c.query('INSERT INTO evaluation_request_completions (request_id,tenant_id,evaluation_id,job_id,worker_id) VALUES ($1,$2,$3,$4,$5)', [
          request.id,
          tenant,
          evaluation.record.id,
          request.jobId,
          'syn-worker',
        ]);
        await c.query('COMMIT');
      });
      expect((await f.migrator.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });

      await forgetProvenance(f.admin);
      const above = revertAbove('evaluation_request_completion');
      expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow('Durable evaluation work must be preserved');

      expect((await f.migrator.query("SELECT version FROM schema_migrations WHERE version='0051'")).rowCount).toBe(1);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='evaluation_request_completions'::regclass")).rows).toEqual([{ forced: true }]);
      await withAdmin(f.admin, async (c) => {
        expect((await c.query('SELECT count(*)::int AS n FROM evaluation_request_completions WHERE tenant_id=$1', [tenant])).rows[0].n).toBe(1);
      });
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  it('refuses to revert H4 cancellations while one exists, as the restricted migrator, and restores forced RLS', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const report = await seedLabReport(f.admin, tenant);
      const actor = 'syn-h4-clinician';
      const ledger = new PostgresLedgerRecordsRepository(connection);
      await withAdmin(f.admin, (c) =>
        c.query(`INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,$2,'active',ARRAY['clinician'],'syn-test')`, [tenant, actor]),
      );
      const capture = captureFor(report);
      const stored = await ledger.insertCapture(tenant, report.uploader, capture);
      const acceptance = await ledger.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture));
      await ledger.insertPatientDecision(tenant, 'syn-verifier', {
        reportId: report.reportId,
        expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
        decision: 'verified',
        method: 'person-confirmed',
        basisCode: 'no-identifier-on-report',
      });
      const service = new EvaluationRequestsService(new EvaluationRequestsRepository(connection), {
        version: 'evaluation-execution-profile/1',
        codeArtifactSha256: hash,
        executionManifestSha256: hash,
        knowledgeSetId: hash,
        recordingsSha256: hash,
      });
      const principal = { tenantId: tenant, sub: actor, roles: ['clinician' as const] };
      const { request } = await service.admit(principal, { reportId: report.reportId, captureId: stored.record.id, acceptanceId: acceptance.record.id, requestId: randomUUID() });
      await service.cancel(principal, request.id);
      expect((await f.migrator.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });

      await forgetProvenance(f.admin);
      const above = revertAbove('evaluation_request_cancellations');
      expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow('Durable evaluation work must be preserved');

      expect((await f.migrator.query("SELECT version FROM schema_migrations WHERE version='0054'")).rowCount).toBe(1);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE oid='evaluation_request_cancellations'::regclass")).rows).toEqual([
        { forced: true },
      ]);
      await withAdmin(f.admin, async (c) => {
        expect((await c.query('SELECT count(*)::int AS n FROM evaluation_request_cancellations WHERE tenant_id=$1', [tenant])).rows[0].n).toBe(1);
      });
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  it.each(cases)('$anchor: a populated table is refused, the refusal rolls back whole, and the setting that allows it still works', async (guard) => {
    const f = await fixture();
    try {
      const me = (await f.migrator.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user')).rows[0];
      expect(me).toEqual({ rolsuper: false, rolbypassrls: false }); // the login under test is the restricted one
      await withAdmin(f.admin, (c) => guard.populate(c, f));
      const version = revertThrough(guard.anchor).reverted.at(-1)!;
      await forgetProvenance(f.admin);
      await revertAboveThenSwitchOff(f.migrator, guard.anchor);

      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(guard.refusal);
      // The refusal left nothing half done: the version is still applied and the tables are still forced.
      expect((await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount).toBe(1);
      const before = await stillForced(f.migrator);
      expect(before.length).toBeGreaterThan(0);
      expect(before.every((t) => t.f)).toBe(true);

      await setting(f.migrator, guard.allow, 'yes');
      expect(await migrateDown(f.migrator, 1)).toEqual([version]);
      expect((await stillForced(f.migrator)).every((t) => t.f)).toBe(true); // lifting FORCE for the check did not outlive the migration
    } finally {
      await f.drop();
    }
  });

  // Spec 006 D01b: no override exists (the ledger's type CHECK cannot be restored while a decision event exists), so a populated table is refused
  // outright; the empty case reverts in the test below.
  it('clinician_result_decisions: a populated table is refused as the migrator, the refusal rolls back whole, and FORCE is restored', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const repo = new PostgresLedgerRecordsRepository(connection);
      const report = await seedLabReport(f.admin, tenant);
      const capture = captureFor(report);
      const stored = await repo.insertCapture(tenant, report.uploader, capture);
      const acceptance = await repo.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture));
      await repo.insertPatientDecision(tenant, 'syn-verifier', {
        reportId: report.reportId,
        expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
        decision: 'verified',
        method: 'person-confirmed',
        basisCode: 'no-identifier-on-report',
      });
      const evaluation = (await repo.insertEvaluation(tenant, 'syn-system', evaluationFor(report, stored.record.id, acceptance.record.id))).record;
      const actor = 'syn-cdr-clinician';
      const shown = await withAdmin(f.admin, async (c) => {
        await c.query(`INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,$2,'active',ARRAY['clinician'],'syn-test')`, [tenant, actor]);
        return (await c.query<{ id: string }>(`SELECT id::text AS id FROM evaluation_results WHERE evaluation_id = $1 AND outcome = 'shown'`, [evaluation.id])).rows[0]!.id;
      });
      await repo.insertClinicianDecision(tenant, actor, {
        resultId: shown,
        evaluationId: evaluation.id as string,
        patientId: report.patientId,
        entryKind: 'decision',
        previousEntryId: null,
        response: 'accepted',
        detailCodes: [],
        reviewBy: null,
        request: { id: randomUUID(), hash },
      });
      const version = revertThrough('clinician_result_decisions').reverted.at(-1)!;
      await forgetProvenance(f.admin);
      await revertAboveThenSwitchOff(f.migrator, 'clinician_result_decisions');
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated clinician decisions/);
      await setting(f.migrator, AUDIT, 'yes'); // no setting allows it: the audit one does not either
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated clinician decisions/);
      expect((await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount).toBe(1);
      expect((await f.migrator.query(`SELECT relforcerowsecurity AS f FROM pg_class WHERE oid = 'clinician_result_decisions'::regclass`)).rows).toEqual([{ f: true }]);
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  // Spec 019 D02a: as D01b, no override exists (the ledger's type CHECK cannot be restored while an acknowledgement event exists); the empty case
  // reverts in the last test below.
  it('result_acknowledgements: a populated table is refused as the migrator, the refusal rolls back whole, and FORCE is restored', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const repo = new PostgresLedgerRecordsRepository(connection);
      const report = await seedLabReport(f.admin, tenant);
      const capture = captureFor(report);
      const stored = await repo.insertCapture(tenant, report.uploader, capture);
      const acceptance = await repo.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture));
      await repo.insertPatientDecision(tenant, 'syn-verifier', {
        reportId: report.reportId,
        expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
        decision: 'verified',
        method: 'person-confirmed',
        basisCode: 'no-identifier-on-report',
      });
      const evaluation = (await repo.insertEvaluation(tenant, 'syn-system', evaluationFor(report, stored.record.id, acceptance.record.id))).record;
      const actor = 'syn-ack-clinician';
      const shown = await withAdmin(f.admin, async (c) => {
        await c.query(`INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,$2,'active',ARRAY['clinician'],'syn-test')`, [tenant, actor]);
        return (await c.query<{ id: string }>(`SELECT id::text AS id FROM evaluation_results WHERE evaluation_id = $1 AND outcome = 'shown'`, [evaluation.id])).rows[0]!.id;
      });
      await repo.insertResultAcknowledgement(tenant, actor, {
        resultId: shown,
        patientId: report.patientId,
        kind: 'review',
        reviewTask: 'result-review',
        displayedBasis: ['active'],
        request: { id: randomUUID(), hash },
      });
      const version = revertThrough('result_acknowledgements').reverted.at(-1)!;
      await forgetProvenance(f.admin);
      await revertAboveThenSwitchOff(f.migrator, 'result_acknowledgements');
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated result acknowledgements/);
      await setting(f.migrator, AUDIT, 'yes'); // no setting allows it: the audit one does not either
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated result acknowledgements/);
      expect((await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount).toBe(1);
      expect((await f.migrator.query(`SELECT relforcerowsecurity AS f FROM pg_class WHERE oid = 'result_acknowledgements'::regclass`)).rows).toEqual([{ f: true }]);
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  // Spec 019 D02b: as D02a, no override (render rows are retained evidence); the empty case reverts in the last test below.
  it('result_render_events: a populated table is refused as the migrator, the refusal rolls back whole, and FORCE is restored', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const repo = new PostgresLedgerRecordsRepository(connection);
      const report = await seedLabReport(f.admin, tenant);
      const capture = captureFor(report);
      const stored = await repo.insertCapture(tenant, report.uploader, capture);
      const acceptance = await repo.insertAcceptance(tenant, 'syn-reviewer', acceptanceFor(stored.record.id, capture));
      await repo.insertPatientDecision(tenant, 'syn-verifier', {
        reportId: report.reportId,
        expectedReport: { patientId: report.patientId, sha256: report.pdfSha256, objectVersion: report.objectVersion },
        decision: 'verified',
        method: 'person-confirmed',
        basisCode: 'no-identifier-on-report',
      });
      const evaluation = (await repo.insertEvaluation(tenant, 'syn-system', evaluationFor(report, stored.record.id, acceptance.record.id))).record;
      const actor = 'syn-render-reader';
      const shown = await withAdmin(f.admin, async (c) => {
        await c.query(`INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,$2,'active',ARRAY['reader'],'syn-test')`, [tenant, actor]);
        return (await c.query<{ id: string }>(`SELECT id::text AS id FROM evaluation_results WHERE evaluation_id = $1 AND outcome = 'shown'`, [evaluation.id])).rows[0]!.id;
      });
      const at = new Date().toISOString();
      const event = {
        episodeId: randomUUID(),
        seq: 0,
        kind: 'exposure' as const,
        resultId: shown,
        measurement: 'viewport' as const,
        ruleVersion: 'render-v1' as const,
        schemaVersion: 1 as const,
        capability: ['intersection-observer' as const, 'page-visibility' as const],
        occurredAt: at,
        continuousMs: 1000,
        cumulativeMs: 1000,
      };
      expect(await new PostgresResultRendersRepository(connection).record(tenant, actor, { sentAt: at, events: [event] })).toEqual({
        stored: 1,
        alreadyStored: 0,
        withoutExposure: 0,
      });
      const version = revertThrough('result_render_events').reverted.at(-1)!;
      await forgetProvenance(f.admin);
      await revertAboveThenSwitchOff(f.migrator, 'result_render_events');
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated result render events/);
      await setting(f.migrator, AUDIT, 'yes'); // no setting allows it: the audit one does not either
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated result render events/);
      expect((await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount).toBe(1);
      expect((await f.migrator.query(`SELECT relforcerowsecurity AS f FROM pg_class WHERE oid = 'result_render_events'::regclass`)).rows).toEqual([{ f: true }]);
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  it('refuses to revert the worker job capability (spec 012) while an issuance record of one exists, as the restricted migrator', async () => {
    const f = await fixture();
    try {
      const above = revertAbove('worker_job_capability');
      expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
      await withAdmin(f.admin, (c) =>
        c.query(`INSERT INTO capability_issuance_log (occurred_at, purpose, request_id, outcome, reason) VALUES (now(), 'evaluation-job', $1, 'refused', 'job-not-held')`, [
          randomUUID(),
        ]),
      );
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow('Capability issuance records must be preserved');
      const version = revertThrough('worker_job_capability').reverted.at(-1)!;
      expect((await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount).toBe(1);
    } finally {
      await f.drop();
    }
  });

  // Spec 020 E1a: as D02a, no override (the ledger's type CHECK cannot be restored while a provenance event exists); the empty case reverts in the last test below.
  it('data_provenance: a populated table is refused as the migrator, the refusal rolls back whole, and FORCE is restored', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const repo = new PostgresLedgerRecordsRepository(connection);
      const report = await seedLabReport(f.admin, tenant);
      await repo.insertCapture(tenant, report.uploader, captureFor(report)); // the capture's provenance row is written in the same transaction
      expect((await withAdmin(f.admin, (c) => c.query('SELECT count(*)::int AS n FROM data_provenance'))).rows).toEqual([{ n: 1 }]);
      const version = revertThrough('data_provenance').reverted.at(-1)!;
      await revertAboveThenSwitchOff(f.migrator, 'data_provenance');
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated data provenance/);
      await setting(f.migrator, AUDIT, 'yes'); // no setting allows it: the audit one does not either
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated data provenance/);
      expect((await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount).toBe(1);
      expect((await f.migrator.query(`SELECT relforcerowsecurity AS f FROM pg_class WHERE oid = 'data_provenance'::regclass`)).rows).toEqual([{ f: true }]);
      // Positive control: with the table empty the same down goes through, so the refusal above was the guard and not a broken revert.
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role = replica');
        await c.query('DELETE FROM data_provenance');
        await c.query(`DELETE FROM ledger_events WHERE event_type = 'data-provenance'`);
      });
      expect(await migrateDown(f.migrator, 1)).toEqual([version]);
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  // Spec 020 E1b: as E1a, no override (the ledger's type CHECK cannot be restored while one of the five events exists). One table at a time is populated, so each
  // of the five tests in the guard's OR is seen to refuse alone; the empty case then reverts as the same login (the positive control).
  it('use-eligibility records: a populated table is refused as the migrator (each table alone), the refusal rolls back whole, FORCE is restored, and empty reverts', async () => {
    const f = await fixture();
    try {
      const report = await seedLabReport(f.admin, tenant);
      const version = revertThrough('use_eligibility').reverted.at(-1)!;
      await revertAboveThenSwitchOff(f.migrator, 'use_eligibility');
      const tables = ['use_grants', 'use_grant_validations', 'use_withdrawals', 'use_restrictions', 'tenant_use_terms'];
      const forced = async () => (await f.migrator.query(`SELECT relname, relforcerowsecurity AS f FROM pg_class WHERE relname = ANY($1) ORDER BY 1`, [tables])).rows;
      const forget = (...subjects: string[]) =>
        withAdmin(f.admin, async (c) => {
          await c.query('BEGIN');
          await c.query('SET LOCAL session_replication_role = replica');
          for (const table of subjects) await c.query(`DELETE FROM ${table}`);
          await c.query(`DELETE FROM ledger_events WHERE subject_table = ANY($1)`, [subjects]);
          await c.query('COMMIT');
        });
      const refused = async (label: string) => {
        await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated use-eligibility records/);
        await setting(f.migrator, AUDIT, 'yes'); // no setting allows it: the audit one does not either
        await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated use-eligibility records/);
        await setting(f.migrator, AUDIT, '');
        expect({ label, applied: (await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount }).toEqual({ label, applied: 1 });
        expect((await forced()).map((r) => r.f)).toEqual([true, true, true, true, true]);
      };

      const terms = await writeUseRecord(f.app, 'tenant_use_terms', termsRow(tenant, 'syn-operator'));
      expect(terms.id).toEqual(expect.any(String));
      await refused('tenant_use_terms');
      await forget('tenant_use_terms');
      await writeUseRecord(f.app, 'use_restrictions', restrictionRow(tenant, report.patientId, 'syn-recorder'));
      await refused('use_restrictions');
      await forget('use_restrictions');
      const grant = grantRow(tenant, report.patientId, 'syn-recorder');
      await writeUseRecord(f.app, 'use_grants', grant);
      await refused('use_grants');
      await writeUseRecord(f.app, 'use_grant_validations', validationRow(tenant, grant.id as string, 'syn-validator'));
      await forget('use_grant_validations');
      await refused('use_grants (after a validation was removed)');
      await writeUseRecord(f.app, 'use_withdrawals', withdrawalRow(tenant, grant.id as string, 'syn-recorder'));
      await forget('use_withdrawals');
      await forget('use_grants');
      // Positive control: with all five tables empty the same down goes through, so the refusals above were the guard and not a broken revert.
      expect(await migrateDown(f.migrator, 1)).toEqual([version]);
    } finally {
      await f.drop();
    }
  });

  // Spec 025 PD-a: as E1a and E1b, no override (the ledger's type CHECK cannot be restored while a `patient-demographics` event exists). A key row alone is refused too.
  // Both tables are FORCE-RLS with no policy for the migrator, so the guard has to lift FORCE to see them: the populated case below is the proof that it does.
  it('patient demographics: a populated table (or a key alone) is refused as the migrator, the refusal rolls back whole, FORCE is restored, and empty reverts', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const repo = new PostgresPatientDemographicsRepository(connection, new PostgresLedgerRecordsRepository(connection));
      const seeded = await seedLabReport(f.admin, tenant);
      const dataKey = randomBytes(32);
      const binding = { tenant, patient: seeded.patientId, keyVersion: 1 };
      await repo.insertVersion(tenant, 'syn-clinician', {
        id: randomUUID(),
        patientId: seeded.patientId,
        keyVersion: 1,
        givenName: sealField(dataKey, binding, 'given_name', 'Synthetic-Given'),
        familyName: sealField(dataKey, binding, 'family_name', 'Synthetic-Family'),
        dateOfBirth: sealField(dataKey, binding, 'date_of_birth', '1980-05-06'),
        sex: 'male',
        birthYear: 1980,
        ethnicity: ['white'],
        newKey: { keyVersion: 1, wrapped: randomBytes(61), provider: 'local' },
      });
      const version = revertThrough('patient_demographics').reverted.at(-1)!;
      await revertAboveThenSwitchOff(f.migrator, 'patient_demographics');
      const forced = async () =>
        (await f.migrator.query(`SELECT relname, relforcerowsecurity AS f FROM pg_class WHERE relname IN ('patient_demographics', 'patient_field_keys') ORDER BY 1`)).rows;
      const refused = async (label: string) => {
        await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated patient demographics/);
        await setting(f.migrator, AUDIT, 'yes'); // no setting allows it: the audit one does not either
        await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated patient demographics/);
        await setting(f.migrator, AUDIT, '');
        expect({ label, applied: (await f.migrator.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version])).rowCount }).toEqual({ label, applied: 1 });
        expect((await forced()).map((r) => r.f)).toEqual([true, true]);
      };
      await refused('a version and its key');
      // The key alone (an erased identity keeps its versions, but a key with none is the other half of the guard's OR).
      await withAdmin(f.admin, async (c) => {
        await c.query('BEGIN');
        await c.query('SET LOCAL session_replication_role = replica');
        await c.query('DELETE FROM patient_demographics');
        await c.query(`DELETE FROM ledger_events WHERE event_type = 'patient-demographics'`);
        await c.query('COMMIT');
      });
      await refused('a key alone');
      await withAdmin(f.admin, async (c) => {
        await c.query('BEGIN');
        await c.query('SET LOCAL session_replication_role = replica');
        await c.query('DELETE FROM patient_field_keys');
        await c.query('COMMIT');
      });
      // Positive control: with both tables empty the same down goes through, so the refusals above were the guard and not a broken revert.
      expect(await migrateDown(f.migrator, 1)).toEqual([version]);
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  it('patient demographics: the migrator (an owner without BYPASSRLS) destroys a key only through patient_field_key_erase(), and a plain DELETE removes nothing', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const repo = new PostgresPatientDemographicsRepository(connection, new PostgresLedgerRecordsRepository(connection));
      const seeded = await seedLabReport(f.admin, tenant);
      const dataKey = randomBytes(32);
      const binding = { tenant, patient: seeded.patientId, keyVersion: 1 };
      await repo.insertVersion(tenant, 'syn-clinician', {
        id: randomUUID(),
        patientId: seeded.patientId,
        keyVersion: 1,
        givenName: sealField(dataKey, binding, 'given_name', 'Synthetic-Given'),
        familyName: sealField(dataKey, binding, 'family_name', 'Synthetic-Family'),
        dateOfBirth: sealField(dataKey, binding, 'date_of_birth', '1980-05-06'),
        sex: null,
        birthYear: 1980,
        ethnicity: null,
        newKey: { keyVersion: 1, wrapped: randomBytes(61), provider: 'local' },
      });
      const keys = async () =>
        (await withAdmin(f.admin, (c) => c.query('SELECT count(*)::int AS n FROM patient_field_keys WHERE patient_id = $1', [seeded.patientId]))).rows[0].n as number;
      expect(await keys()).toBe(1);
      const stray = await f.migrator.query('DELETE FROM patient_field_keys WHERE patient_id = $1', [seeded.patientId]);
      expect(stray.rowCount).toBe(0); // FORCE row-level security: the owner sees no row to delete
      expect(await keys()).toBe(1);
      expect((await f.migrator.query('SELECT patient_field_key_erase($1, $2) AS destroyed', [tenant, seeded.patientId])).rows).toEqual([{ destroyed: true }]);
      expect(await keys()).toBe(0);
      expect((await withAdmin(f.admin, (c) => c.query('SELECT count(*)::int AS n FROM patient_demographics WHERE patient_id = $1', [seeded.patientId]))).rows).toEqual([{ n: 1 }]); // the version stays
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });

  it('with nothing in those tables every one of these rollbacks goes through, so a guard refuses populated data and not everything', async () => {
    const f = await fixture();
    try {
      const through = revertThrough('report_evidence');
      await setting(f.migrator, AUDIT, 'yes'); // for the unconditional audit guards above 0010
      const above = revertAbove('report_evidence');
      expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
      await setting(f.migrator, AUDIT, '');
      expect(await migrateDown(f.migrator, 1)).toEqual([through.reverted.at(-1)]);
      expect((await stillForced(f.migrator)).every((t) => t.f)).toBe(true);
    } finally {
      await f.drop();
    }
  });
});

describe('EHR provenance down guard as the non-superuser migrator', () => {
  it('preserves imported medication evidence hidden by forced row security', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const above = revertAbove('ehr_medication_origin');
      if (above.steps) await migrateDown(f.migrator, above.steps);
      const { patientId } = await seedLabReport(f.admin, tenant);
      const linkId = randomUUID();
      const actor = 'SYN-clinician';
      await connection.withTenant(
        tenant,
        async (client) => {
          await client.query("INSERT INTO patient_identifiers (id,tenant_id,patient_id,system,value_digest,created_by) VALUES ($1,$2,$3,'ehr-r4',$4,$5)", [
            linkId,
            tenant,
            patientId,
            randomBytes(32),
            actor,
          ]);
          await insertMedication(
            client,
            new PostgresLedgerRecordsRepository(connection),
            tenant,
            actor,
            {
              id: randomUUID(),
              entryId: randomUUID(),
              patientId,
              name: 'syn-ingredient',
              requestHash: hash,
              input: { requestId: randomUUID(), rxcui: '991001', listVersion: hash, status: 'active', startMonth: null, stopMonth: null, source: 'clinician-entered' },
            },
            { linkId, orderDigest: randomBytes(32), requestId: randomUUID(), exportedAt: '2026-12-20T14:00:00Z', version: 1 },
          );
        },
        { actor },
      );
      expect((await f.migrator.query('SELECT ehr_link_id FROM patient_medications WHERE tenant_id=$1', [tenant])).rows).toEqual([]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Cannot remove EHR provenance/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='patient_medications'")).rows).toEqual([{ forced: true }]);
      await connection.withTenant(
        tenant,
        async (client) => {
          expect((await client.query('SELECT ehr_link_id FROM patient_medications WHERE tenant_id=$1', [tenant])).rows).toEqual([{ ehr_link_id: linkId }]);
        },
        { actor },
      );
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });
});

describe('patient medications down guard as the non-superuser migrator', () => {
  it('refuses populated records with FORCE restored, and restores the prior ledger function when empty', async () => {
    const f = await fixture();
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      expect((await f.migrator.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
      const above = revertAbove('patient_medications');
      if (above.steps) await migrateDown(f.migrator, above.steps);
      const seeded = await seedLabReport(f.admin, tenant);
      const repo = new PostgresPatientMedicationsRepository(connection, new PostgresLedgerRecordsRepository(connection));
      await repo.insertVersion(tenant, 'SYN-clinician', {
        id: randomUUID(),
        entryId: randomUUID(),
        patientId: seeded.patientId,
        name: 'syn-ingredient',
        requestHash: 'a'.repeat(64),
        input: { requestId: randomUUID(), rxcui: '991001', listVersion: 'a'.repeat(64), status: 'active', startMonth: null, stopMonth: null, source: 'clinician-entered' },
      });
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM patient_medications')).rows).toEqual([{ n: 0 }]); // FORCE hides rows from the owner.
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated patient medications/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='patient_medications'")).rows).toEqual([{ forced: true }]);
      // Remove synthetic fixtures only as the test administrator, to exercise the empty down path in the same database.
      await withAdmin(f.admin, async (c) => {
        await c.query('BEGIN');
        await c.query('SET LOCAL session_replication_role = replica');
        await c.query('DELETE FROM patient_medications');
        await c.query("DELETE FROM ledger_events WHERE event_type='patient-medication'");
        await c.query('COMMIT');
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0066']);
      expect((await f.migrator.query("SELECT to_regclass('patient_medications') AS name")).rows).toEqual([{ name: null }]);
      const fn = (await f.migrator.query("SELECT pg_get_functiondef('ledger_event_row_exists()'::regprocedure) AS body")).rows[0].body;
      expect(fn).toContain('patient_demographics');
      expect(fn).not.toContain('patient_medications');
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });
});

describe('patient follow-ups down guard as the non-superuser migrator', () => {
  it('refuses populated follow-ups despite FORCE RLS and reverses the empty migration', async () => {
    const f = await fixture();
    const above = revertAbove('patient_followups');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const seeded = await seedLabReport(f.admin, tenant);
      await withAdmin(f.admin, (c) =>
        c.query("INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,'SYN-followup-author','active',ARRAY['clinician'],'synthetic-test')", [tenant]),
      );
      const ledger = new PostgresLedgerRecordsRepository(connection);
      const medications = new PostgresPatientMedicationsRepository(connection, ledger);
      const medication = await medications.insertVersion(tenant, 'SYN-followup-author', {
        id: randomUUID(),
        entryId: randomUUID(),
        patientId: seeded.patientId,
        name: 'syn-ingredient',
        requestHash: 'a'.repeat(64),
        input: { requestId: randomUUID(), rxcui: '991001', listVersion: 'a'.repeat(64), status: 'active', startMonth: null, stopMonth: null, source: 'clinician-entered' },
      });
      const records = new PostgresPatientFollowupsRepository(connection, ledger);
      await records.record(tenant, 'SYN-followup-author', seeded.patientId, {
        requestId: randomUUID(),
        action: 'schedule',
        medicationId: medication.id,
        decisionId: null,
        assessment: null,
        note: 'Synthetic follow-up',
        next: { date: '2026-01-01', timezone: 'America/Puerto_Rico', assignee: 'SYN-followup-author' },
      });
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM patient_followups')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated patient follow-ups/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='patient_followups'")).rows).toEqual([{ forced: true }]);
      await withAdmin(f.admin, async (c) => {
        await c.query('BEGIN');
        await c.query('SET LOCAL session_replication_role=replica');
        await c.query('DELETE FROM patient_followups');
        await c.query("DELETE FROM ledger_events WHERE event_type='patient-followup'");
        await c.query('COMMIT');
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0067']);
      expect((await f.migrator.query("SELECT to_regclass('patient_followups') AS name")).rows).toEqual([{ name: null }]);
      const fn = (await f.migrator.query("SELECT pg_get_functiondef('ledger_event_row_exists()'::regprocedure) AS body")).rows[0].body;
      expect(fn).toContain('patient_medications');
      expect(fn).not.toContain('patient_followups');
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });
});

describe('follow-up closure acknowledgements down guard as the non-superuser migrator (spec 047)', () => {
  it('refuses populated acknowledgements despite FORCE RLS and reverses the empty migration to the event types before it', async () => {
    const f = await fixture();
    const above = revertAbove('followup_closure_acks');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    const connection = new TestDatabase({ url: f.app, ssl: 'disable' });
    try {
      const seeded = await seedLabReport(f.admin, tenant);
      await withAdmin(f.admin, (c) =>
        c.query(
          "INSERT INTO tenant_memberships (tenant_id,sub,status,roles,changed_by) VALUES ($1,'SYN-ack-assignee','active',ARRAY['clinician'],'synthetic-test'),($1,'SYN-ack-colleague','active',ARRAY['clinician'],'synthetic-test')",
          [tenant],
        ),
      );
      const ledger = new PostgresLedgerRecordsRepository(connection);
      const medications = new PostgresPatientMedicationsRepository(connection, ledger);
      const medication = await medications.insertVersion(tenant, 'SYN-ack-assignee', {
        id: randomUUID(),
        entryId: randomUUID(),
        patientId: seeded.patientId,
        name: 'syn-ingredient',
        requestHash: 'a'.repeat(64),
        input: { requestId: randomUUID(), rxcui: '991001', listVersion: 'a'.repeat(64), status: 'active', startMonth: null, stopMonth: null, source: 'clinician-entered' },
      });
      const records = new PostgresPatientFollowupsRepository(connection, ledger);
      const base = { medicationId: medication.id, decisionId: null, assessment: null } as const;
      const saved = await records.record(tenant, 'SYN-ack-assignee', seeded.patientId, {
        ...base,
        requestId: randomUUID(),
        action: 'schedule',
        note: 'Synthetic follow-up',
        next: { date: '2026-01-01', timezone: 'America/Puerto_Rico', assignee: 'SYN-ack-assignee' },
      });
      const dismissed = await records.record(tenant, 'SYN-ack-colleague', seeded.patientId, {
        ...base,
        requestId: randomUUID(),
        action: 'dismiss',
        threadId: saved.threadId,
        expectedVersion: 1,
        note: 'Synthetic: covered',
        next: null,
      });
      await records.acknowledge(tenant, 'SYN-ack-assignee', saved.threadId, { requestId: randomUUID(), followupId: dismissed.id });
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM patient_followup_closure_acks')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated follow-up closure acknowledgements/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='patient_followup_closure_acks'")).rows).toEqual([{ forced: true }]);
      await withAdmin(f.admin, async (c) => {
        await c.query('BEGIN');
        await c.query('SET LOCAL session_replication_role=replica');
        await c.query('DELETE FROM patient_followup_closure_acks');
        await c.query("DELETE FROM ledger_events WHERE event_type='patient-followup-closure-ack'");
        await c.query('COMMIT');
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0076']);
      expect((await f.migrator.query("SELECT to_regclass('patient_followup_closure_acks') AS name")).rows).toEqual([{ name: null }]);
      const fn = (await f.migrator.query("SELECT pg_get_functiondef('ledger_event_row_exists()'::regprocedure) AS body")).rows[0].body;
      expect(fn).toContain('patient_followups');
      expect(fn).not.toContain('patient_followup_closure_acks');
      const types = (await f.migrator.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname='ledger_events_type_valid'")).rows[0].def;
      expect(types).toContain('patient-followup');
      expect(types).not.toContain('patient-followup-closure-ack');
      // 0076 comes back first, then every migration this test reverted above it (none while 0076 was the newest).
      expect(await migrateUp(f.migrator)).toEqual(['0076', ...[...above.reverted].reverse()]);
    } finally {
      await connection.onModuleDestroy();
      await f.drop();
    }
  });
});

describe('structured revisions down guard as the non-superuser migrator', () => {
  it('sees populated evidence behind FORCE RLS and reverses only an empty migration', async () => {
    const f = await fixture();
    const above = revertAbove('structured_report_revisions');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      // Isolate the destructive down guard: deliberate owner-only fixture, without application writes or an event.
      const laboratoryReport = JSON.parse(readFileSync(resolve(__dirname, '../../../../data/fixtures/pgx-contracts/resolved/package.json'), 'utf8')).report;
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query(
          `INSERT INTO structured_report_revisions
          (id,tenant_id,created_by,ledger_event_id,report_id,patient_id,report_sha256,object_version,patient_link_decision_id,parser_version,laboratory_report)
          VALUES ($1,$2,'syn-author',$3,$4,$5,$6,'syn-version',$7,'pgx-synthetic-0.1',$8)`,
          [randomUUID(), tenant, randomUUID(), randomUUID(), randomUUID(), hash, randomUUID(), laboratoryReport],
        );
      });
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM structured_report_revisions')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated structured report revisions/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='structured_report_revisions'")).rows).toEqual([{ forced: true }]);
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query('DELETE FROM structured_report_revisions');
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0068']);
      expect((await f.migrator.query("SELECT to_regclass('structured_report_findings') AS view, to_regclass('structured_report_revisions') AS table")).rows).toEqual([
        { view: null, table: null },
      ]);
      const body = (await f.migrator.query("SELECT pg_get_functiondef('ledger_event_row_exists()'::regprocedure) AS body")).rows[0].body;
      expect(body).toContain('patient_followups');
      expect(body).not.toContain('structured_report_revisions');
      expect(await migrateUp(f.migrator)).toEqual(['0068', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});

describe('structured findings review down guard as the non-superuser migrator', () => {
  it('sees populated decisions behind FORCE RLS and reverses only an empty migration', async () => {
    const f = await fixture();
    const above = revertAbove('structured_findings_review');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      // Deliberate owner-only fixtures: foreign keys and triggers are off, so no application write or event is needed.
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query(
          `INSERT INTO structured_finding_reviews
          (id,tenant_id,created_by,ledger_event_id,request_id,revision_id,report_id,patient_id,report_sha256,object_version,patient_link_decision_id,source_finding_id,decision,reason_code)
          VALUES ($1,$2,'syn-reviewer',$3,$4,$5,$6,$7,$8,'syn-version',$9,'syn-finding-a','accepted-as-evidence','matches-source')`,
          [randomUUID(), tenant, randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), hash, randomUUID()],
        );
      });
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM structured_finding_reviews')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated structured finding reviews/);
      expect(
        (
          await f.migrator.query(
            "SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname IN ('structured_finding_reviews','structured_source_resolutions') ORDER BY relname",
          )
        ).rows,
      ).toEqual([{ forced: true }, { forced: true }]);
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query('DELETE FROM structured_finding_reviews');
        await c.query(
          `INSERT INTO structured_source_resolutions
          (id,tenant_id,created_by,ledger_event_id,request_id,patient_id,laboratory_id,series_id,revision,revision_ids,outcome,chosen_revision_id,reason_code)
          VALUES ($1,$2,'syn-reviewer',$3,$4,$5,'syn-lab','syn-series',1,ARRAY[$6,$7]::uuid[],'keep-held',NULL,'awaiting-laboratory')`,
          [randomUUID(), tenant, randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()],
        );
      });
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated structured finding reviews or source resolutions/);
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query('DELETE FROM structured_source_resolutions');
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0069']);
      expect((await f.migrator.query("SELECT to_regclass('structured_finding_reviews') AS a, to_regclass('structured_source_resolutions') AS b")).rows).toEqual([
        { a: null, b: null },
      ]);
      const body = (await f.migrator.query("SELECT pg_get_functiondef('ledger_event_row_exists()'::regprocedure) AS body")).rows[0].body;
      expect(body).toContain('structured_report_revisions');
      expect(body).not.toContain('structured_finding_reviews');
      expect(await migrateUp(f.migrator)).toEqual(['0069', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});

describe('evaluations structured source down guard as the non-superuser migrator', () => {
  it('sees a populated structured evaluation behind FORCE RLS and reverses only a migration with none', async () => {
    const f = await fixture();
    const above = revertAbove('evaluations_structured_source');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      // Deliberate owner-only fixture: foreign keys and triggers are off, so no application write or event is needed. The table's own checks still apply.
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query(
          `INSERT INTO evaluations
          (id,tenant_id,created_by,ledger_event_id,patient_id,report_id,capture_id,capture_acceptance_id,disposition,hold_code,binding,knowledge_set_id,engine_version,gene_inputs,occurrences,identity_key,source_kind,structured_revision_id)
          VALUES ($1,$2,'syn-system',$3,$4,$5,NULL,NULL,'held','findings-not-reviewed','{}'::jsonb,$6,'syn-engine','[]'::jsonb,'[]'::jsonb,$7,'structured-revision',$8)`,
          [randomUUID(), tenant, randomUUID(), randomUUID(), randomUUID(), hash, 'b'.repeat(64), randomUUID()],
        );
      });
      // The migrator sees none of the owner's rows through FORCE RLS: the guard must still find it.
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM evaluations')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop evaluations that rest on a structured revision/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='evaluations'")).rows).toEqual([{ forced: true }]);
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query("DELETE FROM evaluations WHERE source_kind='structured-revision'");
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0070']);
      const columns = (
        await f.migrator.query(
          "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name='evaluations' AND column_name IN ('capture_id','source_kind','structured_revision_id') ORDER BY column_name",
        )
      ).rows;
      expect(columns).toEqual([{ column_name: 'capture_id', is_nullable: 'NO' }]);
      const parent = (await f.migrator.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname='data_provenance_parent_kind'")).rows[0].def;
      expect(parent).not.toContain('structured-revision');
      expect(await migrateUp(f.migrator)).toEqual(['0070', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});

describe('evaluation result identifiers down guard as the non-superuser migrator', () => {
  it('sees a result carrying identifiers behind FORCE RLS and reverses only a migration with none', async () => {
    const f = await fixture();
    const above = revertAbove('evaluation_result_identifiers');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      // Deliberate owner-only fixture: foreign keys and triggers are off, so no application write or event is needed. The table's own checks still apply.
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query(
          `INSERT INTO evaluation_results
          (tenant_id,evaluation_id,ordinal,drug,genes,outcome,reason_code,citation,guideline_id,guideline_version,gene_evidence,drug_rxcui,gene_hgnc_ids,pharmvar_versions,cell_origin)
          VALUES ($1,$2,0,'drugq',ARRAY['GENEA'],'held','out-of-review-scope','{}'::jsonb,'drugq-genea','synthetic-1','[]'::jsonb,
                  'syn-rxcui-drugq',ARRAY['syn-hgnc-genea'],ARRAY['syn-pharmvar-1.0'],'unknown')`,
          [tenant, randomUUID()],
        );
      });
      // The migrator sees none of the owner's rows through FORCE RLS: the guard must still find it.
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM evaluation_results')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop identifiers that stored results carry/);
      expect((await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname='evaluation_results'")).rows).toEqual([{ forced: true }]);
      // A result without identifiers does not block the down.
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query('DELETE FROM evaluation_results WHERE drug_rxcui IS NOT NULL');
        await c.query(
          `INSERT INTO evaluation_results (tenant_id,evaluation_id,ordinal,drug,genes,outcome,reason_code,gene_evidence)
           VALUES ($1,$2,0,'drugq',ARRAY[]::text[],'no-guideline','no-guideline-for-drug','[]'::jsonb)`,
          [tenant, randomUUID()],
        );
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0071']);
      const columns = (
        await f.migrator.query(
          "SELECT column_name FROM information_schema.columns WHERE table_name='evaluation_results' AND column_name IN ('drug_rxcui','gene_hgnc_ids','pharmvar_versions','cell_origin')",
        )
      ).rows;
      expect(columns).toEqual([]);
      expect(await migrateUp(f.migrator)).toEqual(['0071', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});

describe('knowledge-gap reason down guard as the non-superuser migrator', () => {
  it('sees a knowledge-gap result behind FORCE RLS and reverses only a migration with none', async () => {
    const f = await fixture();
    const above = revertAbove('knowledge_gap_reason');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      // Deliberate owner-only fixture, as above: foreign keys and triggers are off, the table's own checks still apply.
      const insert = (reason: string, outcome: string) =>
        withAdmin(f.admin, async (c) => {
          await c.query('SET session_replication_role=replica');
          await c.query(
            `INSERT INTO evaluation_results (tenant_id,evaluation_id,ordinal,drug,genes,outcome,reason_code,gene_evidence)
             VALUES ($1,$2,0,'drugz',ARRAY['GENEA','GENEB'],$3,$4,'[]'::jsonb)`,
            [tenant, randomUUID(), outcome, reason],
          );
        });
      await insert('knowledge-gap', 'held');
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM evaluation_results')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to revert: stored results carry knowledge-gap/);
      expect(
        (await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname IN ('evaluation_results','evaluation_gene_states') ORDER BY relname")).rows,
      ).toEqual([{ forced: true }, { forced: true }]);
      // A citation-less no-published-recommendation, the form stored before 0074, does not block the down.
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query("DELETE FROM evaluation_results WHERE reason_code = 'knowledge-gap'");
      });
      await insert('no-published-recommendation', 'no-published-recommendation');
      expect(await migrateDown(f.migrator, 1)).toEqual(['0074']);
      await expect(insert('knowledge-gap', 'held')).rejects.toThrow(/evaluation_results_reason|evaluation_results_shape/);
      expect(await migrateUp(f.migrator)).toEqual(['0074', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});

describe('clinical-context-required reason down guard as the non-superuser migrator', () => {
  it('sees a clinical-context-required result behind FORCE RLS and reverses only a migration with none', async () => {
    const f = await fixture();
    const above = revertAbove('clinical_context_required_reason');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      const insert = (reason: string, outcome: string) =>
        withAdmin(f.admin, async (c) => {
          await c.query('SET session_replication_role=replica');
          await c.query(
            `INSERT INTO evaluation_results (tenant_id,evaluation_id,ordinal,drug,genes,outcome,reason_code,gene_evidence)
             VALUES ($1,$2,0,'drugz',ARRAY['GENEA'],$3,$4,'[]'::jsonb)`,
            [tenant, randomUUID(), outcome, reason],
          );
        });
      await insert('clinical-context-required', 'held');
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM evaluation_results')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to revert: stored results carry clinical-context-required/);
      expect(
        (await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname IN ('evaluation_results','evaluation_gene_states') ORDER BY relname")).rows,
      ).toEqual([{ forced: true }, { forced: true }]);
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query("DELETE FROM evaluation_results WHERE reason_code = 'clinical-context-required'");
      });
      await insert('knowledge-gap', 'held');
      expect(await migrateDown(f.migrator, 1)).toEqual(['0088']);
      await expect(insert('clinical-context-required', 'held')).rejects.toThrow(/evaluation_results_reason|evaluation_results_shape/);
      expect(await migrateUp(f.migrator)).toEqual(['0088', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});

describe('treatment episodes and observations down guard as the non-superuser migrator', () => {
  it('sees populated rows behind FORCE RLS and reverses only when both tables are empty', async () => {
    const f = await fixture();
    const above = revertAbove('treatment_episodes_and_outcomes');
    if (above.steps) expect(await migrateDown(f.migrator, above.steps)).toEqual(above.reverted);
    try {
      const epId = randomUUID();
      const logicalEpId = randomUUID();
      const obsId = randomUUID();
      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query(
          `INSERT INTO treatment_episodes (id,tenant_id,created_by,ledger_event_id,patient_id,episode_id,version,medication_id,status,started_on,route,frequency,pgx_guided,source,creation_request_id,creation_request_hash)
           VALUES ($1,$2,'clinician-1',$3,$4,$5,1,$6,'active','2026-12-15','oral','once daily',true,'clinician-entered',$7,$8)`,
          [epId, tenant, randomUUID(), randomUUID(), logicalEpId, randomUUID(), randomUUID(), 'a'.repeat(64)],
        );
        await c.query(
          `INSERT INTO treatment_observations (id,tenant_id,created_by,ledger_event_id,patient_id,episode_id,episode_version_id,observation_kind,observed_on,observed_timezone,outcome_category,adherence,source,creation_request_id,creation_request_hash)
           VALUES ($1,$2,'clinician-1',$3,$4,$5,$6,'baseline','2026-12-15','America/Puerto_Rico','not-assessed','taking-reported','clinician-assessed',$7,$8)`,
          [obsId, tenant, randomUUID(), randomUUID(), logicalEpId, epId, randomUUID(), 'b'.repeat(64)],
        );
      });
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM treatment_episodes')).rows).toEqual([{ n: 0 }]);
      expect((await f.migrator.query('SELECT count(*)::int AS n FROM treatment_observations')).rows).toEqual([{ n: 0 }]);
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated treatment observations/);
      expect(
        (await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname IN ('treatment_episodes','treatment_observations') ORDER BY relname")).rows,
      ).toEqual([{ forced: true }, { forced: true }]);

      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query('DELETE FROM treatment_observations');
      });
      await expect(migrateDown(f.migrator, 1)).rejects.toThrow(/Refusing to drop populated treatment episodes/);
      expect(
        (await f.migrator.query("SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname IN ('treatment_episodes','treatment_observations') ORDER BY relname")).rows,
      ).toEqual([{ forced: true }, { forced: true }]);

      await withAdmin(f.admin, async (c) => {
        await c.query('SET session_replication_role=replica');
        await c.query('DELETE FROM treatment_episodes');
      });
      expect(await migrateDown(f.migrator, 1)).toEqual(['0089']);
      expect((await f.migrator.query("SELECT to_regclass('treatment_episodes') AS ep, to_regclass('treatment_observations') AS obs")).rows).toEqual([{ ep: null, obs: null }]);
      const fn = (await f.migrator.query("SELECT pg_get_functiondef('ledger_event_row_exists()'::regprocedure) AS def")).rows[0].def as string;
      expect(fn).not.toContain('treatment_episodes');
      expect(fn).not.toContain('treatment_observations');
      expect(await migrateUp(f.migrator)).toEqual(['0089', ...above.reverted.slice().reverse()]);
    } finally {
      await f.drop();
    }
  });
});
