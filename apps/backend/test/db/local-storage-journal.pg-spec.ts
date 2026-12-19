import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import type { Database } from '../../src/db/database';
import { PostgresReportsRepository } from '../../src/storage/postgres/reports.repository';
import { PostgresPatientsRepository } from '../../src/storage/postgres/patients.repository';
import type { UploadAttempt } from '../../src/storage/upload-attempt';
import { createEphemeralDatabase, type EphemeralDatabase } from '../helpers/database';
import { TestDatabase } from '../helpers/tenant-pass';
let fixture: EphemeralDatabase, db: Database, repo: PostgresReportsRepository, owner: Client;
const tenant = 'synthetic-local-tenant';
let runId: string;
beforeEach(async () => {
  fixture = await createEphemeralDatabase();
  db = new TestDatabase({ url: fixture.appUrl, ssl: 'disable' });
  repo = new PostgresReportsRepository(db);
  owner = new Client({ connectionString: fixture.adminUrl });
  await owner.connect();
  runId = randomUUID();
});
afterEach(async () => {
  await db.onModuleDestroy();
  await owner.end();
  await fixture.drop();
});
async function declaration(sizeBytes = 10485760) {
  const patientId = randomUUID(),
    id = randomUUID(),
    stamp = new Date().toISOString();
  await new PostgresPatientsRepository(db).insert({
    id: patientId,
    tenantId: tenant,
    label: `SYN-${id.slice(0, 8)}`,
    createdBy: 'synthetic-user',
    createdAt: stamp,
    updatedAt: stamp,
  });
  await repo.insert({
    id,
    patientId,
    tenantId: tenant,
    createdBy: 'synthetic-user',
    type: 'lab-pdf',
    filename: 'inert.pdf',
    sizeBytes,
    status: 'received',
    createdAt: stamp,
    updatedAt: stamp,
  });
  const revision = (await repo.findById(tenant, id))!.uploadRevision!;
  const a: UploadAttempt = {
    id: randomUUID(),
    requestId: randomUUID(),
    runId,
    tenantId: tenant,
    reportId: id,
    patientId,
    principal: 'synthetic-user',
    revision,
    declarationRevision: revision,
    type: 'lab-pdf',
    sizeBytes,
    contentType: 'application/pdf',
    sha256: 'a'.repeat(64),
    key: `local-storage/${runId}/${randomUUID()}`,
    state: 'declared',
    validated: false,
    cancelRequested: false,
    version: null,
    writer: null,
    leaseUntil: new Date(Date.now() + 3600000).toISOString(),
    createdAt: stamp,
  };
  return { a, revision };
}
it('enforces the aggregate 100 MiB quota under concurrent reservations and keeps foreign RLS empty', async () => {
  const inputs = await Promise.all(Array.from({ length: 11 }, () => declaration()));
  const attempts = await Promise.all(inputs.map((i) => repo.declareAttempt(i.a, i.revision)));
  expect(attempts.filter(Boolean)).toHaveLength(10);
  expect(await repo.runStatus(tenant, runId)).toMatchObject({ pendingBytes: 104857600, pendingCount: 10 });
  expect(await repo.runStatus('foreign-tenant', runId)).toMatchObject({ pendingBytes: 0, pendingCount: 0 });
  expect(await repo.runAttempts('foreign-tenant', runId)).toEqual([]);
});
it('a failed reconciliation blocks admission until an affirmative success is recorded', async () => {
  const i = await declaration(10);
  await repo.declareAttempt(i.a, i.revision);
  await repo.recordReconciliation(tenant, runId, false);
  const next = await declaration(10);
  expect(await repo.declareAttempt(next.a, next.revision)).toBeUndefined();
  expect((await repo.runStatus(tenant, runId)).cleanupStalled).toBe(true);
  await repo.recordReconciliation(tenant, runId, true);
  expect(await repo.declareAttempt(next.a, next.revision)).toBeTruthy();
  expect((await repo.runStatus(tenant, runId)).lastReconciledAt).toBeTruthy();
});
it('engine-enforced identity retains the metadata row and rejects reassociation even for the owner', async () => {
  const i = await declaration(10);
  const a = (await repo.declareAttempt(i.a, i.revision))!;
  await expect(owner.query('DELETE FROM reports WHERE tenant_id=$1 AND id=$2', [tenant, a.reportId])).rejects.toMatchObject({ code: '23503' });
  await expect(owner.query('UPDATE report_upload_attempts SET sha256=$3 WHERE tenant_id=$1 AND id=$2', [tenant, a.id, 'b'.repeat(64)])).rejects.toMatchObject({ code: '23000' });
  const other = await declaration(10);
  await expect(
    owner.query(
      'INSERT INTO report_upload_attempts(id,request_id,run_id,tenant_id,report_id,patient_id,principal,revision,declaration_revision,type,size_bytes,content_type,sha256,storage_key,state,lease_until) SELECT $3,$4,run_id,tenant_id,report_id,$5,principal,revision,declaration_revision,type,size_bytes,content_type,sha256,$6,state,lease_until FROM report_upload_attempts WHERE tenant_id=$1 AND id=$2',
      [tenant, a.id, randomUUID(), randomUUID(), other.a.patientId, `local-storage/${runId}/${randomUUID()}`],
    ),
  ).rejects.toMatchObject({ code: '23503' });
});
it('default grace preserves recent expiry; a zero grace claim freezes commit and cannot double-release quota', async () => {
  const i = await declaration(10);
  const a = (await repo.declareAttempt(i.a, i.revision))!;
  const identity = { tenantId: tenant, principal: a.principal, reportId: a.reportId, id: a.id, revision: a.revision };
  await owner.query("UPDATE report_upload_attempts SET lease_until=now()-interval '1 minute' WHERE tenant_id=$1 AND id=$2", [tenant, a.id]);
  expect(await repo.claimCleanup(tenant, a.id, 86400)).toBe(false);
  expect(await repo.claimCleanup(tenant, a.id, 0)).toBe(true);
  expect(await repo.beginAttempt(identity, randomUUID())).toBe(false);
  expect(await repo.commitAttempt(identity)).toBe(false);
  await repo.finishCleanup(tenant, a.id);
  await repo.finishCleanup(tenant, a.id);
  expect((await repo.runStatus(tenant, runId)).pendingBytes).toBe(0);
});
