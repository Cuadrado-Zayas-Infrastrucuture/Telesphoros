import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { LedgerVerifier } from '../../src/ledger/verifier';
import { PgTenantUseTermsAdmin } from '../../src/use-eligibility/pg-tenant-use-terms-admin';
import { runTenantUseTerms } from '../../src/use-eligibility/tenant-use-terms-cli';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { registerTenantRow } from '../helpers/membership';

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

  /** The two logins the command holds: the application's, which writes, and the operator's, which makes the capability. */
  async function withClients<T>(fn: (client: Client, operator: Client) => Promise<T>): Promise<T> {
    const client = new Client({ connectionString: db.appUrl, application_name: 'tenant-use-terms-cli-test' });
    const operator = new Client({ connectionString: db.adminUrl, application_name: 'tenant-use-terms-cli-operator' });
    try {
      await client.connect();
      await operator.connect();
      return await fn(client, operator);
    } finally {
      await Promise.allSettled([client.end(), operator.end()]);
    }
  }

  it('records terms, lists them under tenant RLS, refuses duplicate (ref, version), isolates tenants, and passes ledger verification', async () => {
    const tenantA = `syn-tenant-${randomUUID().slice(0, 8)}`;
    const tenantB = `syn-tenant-${randomUUID().slice(0, 8)}`;

    await withAdmin(db.adminUrl, async (c) => {
      for (const tenant of [tenantA, tenantB]) await registerTenantRow(c, tenant);
    });

    await withClients(async (client, operator) => {
      const admin = new PgTenantUseTermsAdmin(client, operator);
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

  const terms = (tenant: string, by = 'syn-operator-1') =>
    `record --tenant ${tenant} --agreement-ref syn-baa-001 --agreement-version v1 --effective-from 2026-01-01T00:00:00Z --purposes research --classifications coded --de-identification true --by ${by}`.split(
      ' ',
    );
  const stored = (tenant: string) =>
    withAdmin(db.adminUrl, async (c) => (await c.query('SELECT count(*)::int AS n FROM tenant_use_terms WHERE tenant_id = $1', [tenant])).rows[0].n);

  it('works with tenant capabilities enforced, where the application login and a bare setting write nothing (DATA-01)', async () => {
    const tenant = `syn-tenant-${randomUUID().slice(0, 8)}`;
    await withAdmin(db.adminUrl, async (c) => {
      await registerTenantRow(c, tenant);
      await c.query(`UPDATE tenant_binding_mode SET mode = 'capability'`);
    });
    await withClients(async (client, operator) => {
      const out: string[] = [];
      const admin = new PgTenantUseTermsAdmin(client, operator);
      expect([await runTenantUseTerms(admin, terms(tenant), (line) => out.push(line)), out]).toEqual([0, [expect.stringMatching(/^recorded: id=/)]]);
      expect(await admin.list(tenant)).toMatchObject([{ tenantId: tenant, createdBy: 'syn-operator-1' }]);
      // Control: the same application login with only the setting sees none of it, so the capability is what made the command work.
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenant]);
      expect((await client.query('SELECT count(*)::int AS n FROM tenant_use_terms')).rows[0].n).toBe(0);
      await client.query('ROLLBACK');
    });
    expect(await stored(tenant)).toBe(1);
  });

  it.each([
    ['an organization that was never registered', undefined],
    ['a suspended organization', 'suspended'],
  ] as const)('refuses %s and stores nothing', async (_what, status) => {
    const tenant = `syn-tenant-${randomUUID().slice(0, 8)}`;
    if (status)
      await withAdmin(db.adminUrl, async (c) => {
        await registerTenantRow(c, tenant);
        await c.query(`UPDATE tenants SET status = $2, changed_by = 'test' WHERE id = $1`, [tenant, status]);
      });
    await withClients(async (client, operator) => {
      const out: string[] = [];
      expect(await runTenantUseTerms(new PgTenantUseTermsAdmin(client, operator), terms(tenant), (line) => out.push(line))).toBe(1);
      expect(out).toEqual(['refused: This organization is not registered, or is not active.']);
    });
    expect(await stored(tenant)).toBe(0);
  });
});
