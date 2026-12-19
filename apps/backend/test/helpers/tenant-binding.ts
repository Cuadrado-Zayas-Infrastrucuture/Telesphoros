import { createHash, randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { ownerUrlFor } from './database';

/**
 * The half of `tenant-pass.ts` that needs only a database: it mints a capability over the owner connection and binds it on a client. It imports nothing
 * from the application, so the worker's suites can use it without building the packages the application needs.
 */

/** How a person is named when a test binds an organization and says nothing about who is acting. */
const UNNAMED = 'test-unnamed';

interface Queryable {
  query(sql: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

/** Writes one capability over an owner connection and returns its token, or undefined in a database migrated only to before capabilities existed. */
export async function mintOver(owner: Queryable, tenantId: string, sub: string | undefined, version: number | undefined): Promise<{ token: string; version: number } | undefined> {
  // Each statement here starts with a comment: the suites that count a repository's own statements must not count the helper's.
  const exists = (await owner.query(`/* test-capabilities */ SELECT to_regclass('public.tenant_capabilities') IS NOT NULL AS yes`)).rows[0]?.yes;
  if (exists !== true) return undefined;
  const token = randomBytes(32).toString('base64url');
  // A capability names a registered organization (foreign key); suites that never registered theirs get it registered here.
  await owner.query(
    `/* test-capabilities */ INSERT INTO tenants (id, display_name, created_by, changed_by) VALUES ($1, $1, 'test-helper', 'test-helper') ON CONFLICT (id) DO NOTHING`,
    [tenantId],
  );
  const { rows } = await owner.query(
    `/* test-capabilities */ INSERT INTO tenant_capabilities (token_hash, tenant_id, sub, membership_version, purpose, issued_at, expires_at)
     VALUES ($1, $2, $3, coalesce($4::bigint, (SELECT m.version FROM tenant_memberships m WHERE m.tenant_id = $2 AND m.sub = $3), 1), 'request', now(), now() + interval '60 seconds')
     RETURNING membership_version`,
    [createHash('sha256').update(token, 'utf8').digest(), tenantId, sub ?? UNNAMED, version ?? null],
  );
  return { token, version: Number(rows[0]!.membership_version) };
}

/**
 * Binds an open transaction on the application login to an organization and a person, as `Database.withTenant` does: both settings and a capability.
 * `session` sets them for the whole connection, for a helper that opens no transaction of its own.
 */
export async function bindTenant(client: Pick<Client, 'query'>, appUrl: string, tenantId: string, actor?: string, options: { session?: boolean } = {}): Promise<void> {
  const owner = new Client({ connectionString: ownerUrlFor(appUrl), application_name: 'test-capabilities' });
  await owner.connect();
  let minted: { token: string } | undefined;
  try {
    minted = await mintOver(owner, tenantId, actor, undefined);
  } finally {
    await owner.end();
  }
  const local = options.session !== true;
  await client.query(`SELECT set_config('app.current_tenant_id', $1, $2)`, [tenantId, local]);
  if (actor !== undefined) await client.query(`SELECT set_config('app.current_actor', $1, $2)`, [actor, local]);
  if (minted) await client.query(`SELECT set_config('app.capability', $1, $2)`, [minted.token, local]);
}

/**
 * The same for a helper whose caller may leave the organization or the person out ON PURPOSE, to prove that the database refuses it. A capability always
 * names both, so with either missing only the plain settings are set.
 */
export async function bindOrLeaveOut(
  client: Pick<Client, 'query'>,
  appUrl: string,
  tenantId: string | null,
  actor: string | null,
  options: { session?: boolean } = {},
): Promise<void> {
  if (tenantId !== null && actor !== null) return bindTenant(client, appUrl, tenantId, actor, options);
  const local = options.session !== true;
  if (tenantId !== null) await client.query(`SELECT set_config('app.current_tenant_id', $1, $2)`, [tenantId, local]);
  if (actor !== null) await client.query(`SELECT set_config('app.current_actor', $1, $2)`, [actor, local]);
}
