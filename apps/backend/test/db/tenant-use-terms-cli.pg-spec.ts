import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { LedgerVerifier } from '../../src/ledger/verifier';
import { PgTenantUseTermsAdmin } from '../../src/use-eligibility/pg-tenant-use-terms-admin';
import { runTenantUseTerms } from '../../src/use-eligibility/tenant-use-terms-cli';
import { createEphemeralDatabase, type EphemeralDatabase } from '../helpers/database';

// Spec 020 E2 at the database: operator CLI writes append-only, ledgered, RLS-isolated `tenant_use_terms`
// rows as `telesphoros_app`. Synthetic data only.
const usingPostgres = process.env.TEST_STORAGE === 'postgres';

(usingPostgres ? describe : describe.skip)('tenant-use-terms operator CLI against PostgreSQL (Spec 020 E2)', () => {
  let db: EphemeralDatabase;

  beforeAll(async () => {
    db = await createEphemeralDatabase();
  }, 60_000);

  afterAll(async () => {
    await db.drop();
  });

  async function withAppClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const client = new Client({ connectionString: db.appUrl, application_name: 'tenant-use-terms-cli-test' });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end();
    }
  }

  it('records terms, lists them under tenant RLS, refuses duplicate (ref, version), isolates tenants, and passes ledger verification', async () => {
    const tenantA = `syn-tenant-${randomUUID().slice(0, 8)}`;
    const tenantB = `syn-tenant-${randomUUID().slice(0, 8)}`;

    await withAppClient(async (client) => {
      const admin = new PgTenantUseTermsAdmin(client);
      const outA: string[] = [];

      const code = await runTenantUseTerms(
        admin,
        [
          'record',
          '--tenant',
          tenantA,
          '--agreement-ref',
          'syn-baa-001',
          '--agreement-version',
          'v1',
          '--effective-from',
          '2026-01-01T00:00:00Z',
          '--purposes',
          'clinical-care,research',
          '--classifications',
          'coded,de-identified',
          '--de-identification',
          'true',
          '--by',
          'syn-operator-1',
        ],
        (line) => outA.push(line),
      );
      expect(code).toBe(0);
      expect(outA[0]).toMatch(/^recorded: id=/);

      // Duplicate (tenant_id, agreement_ref, agreement_version) is refused cleanly.
      const dupOut: string[] = [];
      const dupCode = await runTenantUseTerms(
        admin,
        [
          'record',
          '--tenant',
          tenantA,
          '--agreement-ref',
          'syn-baa-001',
          '--agreement-version',
          'v1',
          '--effective-from',
          '2026-02-01T00:00:00Z',
          '--purposes',
          'clinical-care',
          '--classifications',
          'coded',
          '--de-identification',
          'false',
          '--by',
          'syn-operator-1',
        ],
        (line) => dupOut.push(line),
      );
      expect(dupCode).toBe(1);
      expect(dupOut[0]).toContain('already exist');

      // Tenant A sees its recorded row; Tenant B sees nothing (FORCE RLS).
      const listA = await admin.list(tenantA);
      const listB = await admin.list(tenantB);
      expect(listA).toHaveLength(1);
      expect(listA[0]).toMatchObject({
        tenantId: tenantA,
        agreementRef: 'syn-baa-001',
        agreementVersion: 'v1',
        authorizedPurposes: ['clinical-care', 'research'],
        authorizedClassifications: ['coded', 'de-identified'],
        deIdentificationAuthorized: true,
        createdBy: 'syn-operator-1',
      });
      expect(listB).toEqual([]);
    });

    // Ledger chain and projection hash verify cleanly for tenantA.
    const verifier = LedgerVerifier.connect(db.verifierUrl);
    try {
      const report = await verifier.verify(tenantA);
      expect(report.status).toBe('ok');
      expect(report.eventsChecked).toBe(1);
    } finally {
      await verifier.close();
    }
  });
});
