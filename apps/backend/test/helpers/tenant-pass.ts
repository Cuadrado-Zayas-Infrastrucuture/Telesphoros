import { Client, Pool, type PoolClient } from 'pg';
import { capabilityAbsentReason, currentRequestAuthority, currentRequestCapability, currentRequestId, type RequestCapability } from '../../src/auth/authority-context';
import { Database, type DatabaseOptions } from '../../src/db/database';
import { ownerUrlFor } from './database';
import { mintOver } from './tenant-binding';

export { bindOrLeaveOut, bindTenant } from './tenant-binding';

/**
 * Tenant capabilities for the PostgreSQL suites that drive the storage layer directly (DATA-01, specs/001-tenant-capability). In production the issuer
 * mints one per request after it has verified a token. These suites have no request and no token, so the OWNER connection of the disposable database
 * writes the same row the issuer's function writes, and the application login then uses it exactly as it would a real one: the row-level security
 * policies, the functions and the checks at COMMIT all read it. The application login itself still cannot make one.
 *
 * A test that means to act WITHOUT a capability (a forged setting, a login with nothing) must not use this file: it sets the plain settings itself.
 */

/** The database is what judges expiry here. The application's own check of `expiresAt` has its own tests, and some suites move the application's clock. */
const NEVER = new Date(8_640_000_000_000_000);

export interface TestDatabaseOptions {
  /** The owner connection, when the database is not on the default test cluster (a rig that restores into its own server). */
  ownerUrl?: string;
  /**
   * For the `Database` of a whole test application: make capabilities only for a spec that calls a repository directly. A request must get its own from
   * the issuer, so one that has none is left without, exactly as in production.
   */
  outsideRequestsOnly?: boolean;
}

/** True inside an HTTP request of a test application, or the organization work it started. */
const insideRequest = () => currentRequestId() !== undefined || currentRequestCapability() !== undefined || capabilityAbsentReason() !== undefined;

/** A capability as a request would hold it, for a spec that builds its own request context. */
export async function issueTestCapability(appUrl: string, tenantId: string, sub: string): Promise<RequestCapability> {
  const owner = new Client({ connectionString: ownerUrlFor(appUrl), application_name: 'test-capabilities' });
  await owner.connect();
  try {
    const minted = await mintOver(owner, tenantId, sub, undefined);
    if (!minted) throw new Error('This database has no tenant capabilities');
    return { token: minted.token, expiresAt: new Date(Date.now() + 60_000), membershipVersion: minted.version };
  } finally {
    await owner.end();
  }
}

/**
 * The application's `Database`, with a capability of its own for each transaction that has none (a request's own capability is used when there is one).
 * `appUrl` must be the application login of a disposable test database: the owner connection is derived from it.
 */
export class TestDatabase extends Database {
  private readonly owner: Pool;

  constructor(
    options: DatabaseOptions,
    private readonly test: TestDatabaseOptions = {},
  ) {
    super(options);
    this.owner = new Pool({
      connectionString: test.ownerUrl ?? ownerUrlFor(options.url),
      max: 4,
      idleTimeoutMillis: 1_000,
      allowExitOnIdle: true,
      application_name: 'test-capabilities',
    });
    this.owner.on('error', () => undefined); // intentional: the database is dropped under idle connections at the end of a suite
  }

  protected override async capabilityFor(tenantId: string, actor?: string): Promise<RequestCapability | undefined> {
    const own = await super.capabilityFor(tenantId, actor);
    if (own || (this.test.outsideRequestsOnly && insideRequest())) return own;
    const authority = currentRequestAuthority();
    const minted = await mintOver(this.owner, tenantId, actor ?? authority?.sub, authority?.version);
    return minted && { token: minted.token, expiresAt: NEVER, membershipVersion: minted.version };
  }

  /** A suite that reverts migrations runs on a schema from before `app_tenant_bound()` (0047), where only the setting binds. */
  protected override async assertSettingStillBinds(client: PoolClient): Promise<void> {
    const { rows } = await client.query<{ yes: boolean }>(`/* test-capabilities */ SELECT to_regprocedure('public.app_tenant_bound()') IS NOT NULL AS yes`);
    if (rows[0]!.yes) await super.assertSettingStillBinds(client);
  }

  override async onModuleDestroy(): Promise<void> {
    await Promise.all([super.onModuleDestroy(), this.owner.end()]);
  }
}
