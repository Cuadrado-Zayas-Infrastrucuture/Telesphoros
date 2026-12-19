import crypto from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { FHIR_GENOMIC_REPORT_PROFILE, HGNC_SYSTEM, LOINC_SYSTEM, PGX_LOINC_CODES, TELESPHOROS_NAMESPACE } from '@telesphoros/fhir-utils';
import { LabOrdersService } from '../../src/lab-orders/lab-orders.service';
import { PatientsRepository } from '../../src/storage/patients.repository';
import { ReportsRepository } from '../../src/storage/reports.repository';
import { createTestApp, usingPostgres } from '../helpers/app';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';

function makeReadyFhirBundle(placerOrderNumber: string, patientId: string) {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: [
      {
        fullUrl: 'urn:uuid:dr-1',
        resource: {
          resourceType: 'DiagnosticReport',
          id: 'syn-dr-pg-1',
          meta: { profile: [FHIR_GENOMIC_REPORT_PROFILE] },
          identifier: [
            { system: `${TELESPHOROS_NAMESPACE}/placer-order`, value: placerOrderNumber },
            { system: 'https://syn-lab.example/filler-order', value: 'FILL-PG-1' },
          ],
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.code }] },
          subject: { reference: `Patient/${patientId}` },
          issued: '2026-12-01T14:30:00Z',
          result: [{ reference: 'Observation/obs-1' }],
          note: [{ text: 'SYNTHETIC ONLY.' }],
        },
      },
      {
        fullUrl: 'urn:uuid:obs-1',
        resource: {
          resourceType: 'Observation',
          id: 'obs-1',
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENOTYPE_DISPLAY.code }] },
          valueCodeableConcept: { text: '*1/*2' },
          component: [
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENE_STUDIED.code }] },
              valueCodeableConcept: { coding: [{ system: HGNC_SYSTEM, code: 'HGNC:2621', display: 'CYP2C19' }] },
            },
          ],
        },
      },
    ],
  };
}

(usingPostgres() ? describe : describe.skip)('lab orders TAT sweep and ingestion-to-report bridge (PostgreSQL 16)', () => {
  let db: EphemeralDatabase;
  let app: NestExpressApplication;
  const tenantA = 'tenant-tat-a';
  const tenantB = 'tenant-tat-b';
  const actor = 'clinician-pg-1';

  beforeAll(async () => {
    db = await createEphemeralDatabase();
    app = await createTestApp({ postgresUrl: db.appUrl, ownerUrl: db.adminUrl });
    await withAdmin(db.adminUrl, async (c) => {
      await c.query(
        `INSERT INTO tenants (id, display_name, status, created_by, changed_by) VALUES ($1, 'Synthetic Tenant A', 'active', 'test-seed', 'test-seed'), ($2, 'Synthetic Tenant B', 'active', 'test-seed', 'test-seed') ON CONFLICT (id) DO NOTHING`,
        [tenantA, tenantB],
      );
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it('stamps overdue open orders via telesphoros_worker job_lab_orders_tat_sweep cleanly and idempotently, rejecting wrong worker', async () => {
    const patients = app.get(PatientsRepository);
    const reports = app.get(ReportsRepository);
    const service = app.get(LabOrdersService);

    const patientId = crypto.randomUUID();
    const now = new Date().toISOString();
    await patients.insert({ id: patientId, tenantId: tenantA, label: 'SYN-TAT-PAT', createdBy: actor, createdAt: now, updatedAt: now });

    const overdue = await service.createOrder(tenantA, actor, {
      patientId,
      orderNumber: 'ORD-PG-OVERDUE',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'SYN-PANEL',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'stat',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-c-1',
    });

    const fresh = await service.createOrder(tenantA, actor, {
      patientId,
      orderNumber: 'ORD-PG-FRESH',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'SYN-PANEL',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2D6'],
      specimenType: 'saliva',
      priority: 'routine',
      tatTier: 'standard-5d',
      consentRecordId: 'syn-c-2',
    });

    // Backdate overdue order's submitted_at by 30h so its rapid-24h SLA is breached.
    const jobId = await withAdmin(db.adminUrl, async (c) => {
      await c.query(`UPDATE pgx_lab_orders SET submitted_at = now() - interval '30 hours' WHERE id = $1`, [overdue.order.id]);
      const inserted = await c.query<{ id: string }>(
        `INSERT INTO jobs (tenant_id, type, payload, idempotency_key, requested_by, state, attempts, locked_by, lease_until, started_at)
         VALUES ($1, 'lab-orders.tat-sweep', '{}', 'tat-sweep-pg-test', 'system:scheduler', 'running', 1, 'w1', now() + interval '5 minutes', now())
         RETURNING id`,
        [tenantA],
      );
      return inserted.rows[0]!.id;
    });

    // Worker claiming another name must be refused.
    await expect(withAdmin(db.workerUrl, (c) => c.query('SELECT * FROM job_lab_orders_tat_sweep($1, $2)', [jobId, 'wrong-worker']))).rejects.toThrow(/does not hold that job/);

    const firstRun = await withAdmin(db.workerUrl, async (c) => (await c.query('SELECT * FROM job_lab_orders_tat_sweep($1, $2)', [jobId, 'w1'])).rows[0]);
    expect(Number(firstRun.breached_count)).toBe(1);
    expect(firstRun.breached_order_ids).toEqual([overdue.order.id]);

    // Second run is idempotent.
    const secondRun = await withAdmin(db.workerUrl, async (c) => (await c.query('SELECT * FROM job_lab_orders_tat_sweep($1, $2)', [jobId, 'w1'])).rows[0]);
    expect(Number(secondRun.breached_count)).toBe(0);

    const overdueLoaded = await service.getOrder(tenantA, overdue.order.id);
    expect(overdueLoaded.order.slaStatus).toBe('breached');
    expect(overdueLoaded.order.tatBreachedAt).not.toBeNull();

    const freshLoaded = await service.getOrder(tenantA, fresh.order.id);
    expect(freshLoaded.order.slaStatus).toBe('on-track');
    expect(freshLoaded.order.tatBreachedAt).toBeNull();

    // Ready FHIR ingestion bridges to linked structured report and marks order resulted.
    await expect(service.ingestFhir(tenantA, actor, makeReadyFhirBundle('ORD-ORPHAN-409', patientId))).rejects.toMatchObject({ status: 409 });
    const receipt = await service.ingestFhir(tenantA, actor, makeReadyFhirBundle('ORD-PG-FRESH', patientId));
    expect(receipt.status).toBe('ready');
    const resulted = await service.getOrder(tenantA, fresh.order.id);
    expect(resulted.order.status).toBe('resulted');
    expect(resulted.order.linkedReportId).not.toBeNull();
    const reportRow = await reports.findById(tenantA, resulted.order.linkedReportId!);
    expect(reportRow?.type).toBe('structured');
  });
});
