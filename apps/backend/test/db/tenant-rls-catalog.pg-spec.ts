import type { Client } from 'pg';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';

// One catalog-wide tenant-isolation invariant, read from a database with every migration applied. The other catalog guards check the tables they
// name; this one finds the tables itself, so a new table with a `tenant_id` column is covered on the day it is added.

/**
 * Tables with a `tenant_id` column whose row-level security is enabled but NOT forced, so their owner is not bound by it. Each needs a reason.
 * A table missing from this list must be forced; a table in this list that is forced, or gone, must be taken off it.
 */
const NOT_FORCED: Readonly<Record<string, string>> = {
  ledger_events: '0005: the owner role maintains the ledger through its functions; the application role is bound by a tenant policy',
  ledger_heads: '0005: as ledger_events',
  ledger_checkpoints: '0005: as ledger_events',
  ledger_incidents: '0011: as the other ledger tables; the application role has no policy and no grant',
  security_events: '0046: its writers are SECURITY DEFINER functions and a trigger owned by the migrator, which must keep writing',
  tenant_memberships: '0017: the owner is the migration login the operator command uses, which must read and write across organizations',
  // Gap GAP-07, decided 2026-11-11: the four below stay unforced. Each was forced in a scratch migration and the suites that use it were run;
  // the results are in docs/status/2026-11-11-rls-force-gap-07.md. FORCE binds only the owner, and every path to these tables runs as the owner
  // by design, so an owner policy wide enough to keep them working would be `USING (true)`: the same as not forcing.
  invitations:
    '0019: the operator command (db invite, PgInvitationAdmin) runs as the migration login that owns it and reads and fulfils invitations across organizations, as for tenant_memberships',
  security_audit_events: '0016: security_audit_record, SECURITY DEFINER as the owner, writes a row for any tenant and for refused requests that have none',
  tenant_capabilities:
    '0028: app_tenant() and the other SECURITY DEFINER lookups read it as the owner before any tenant is known, and the sweep removes expired rows across organizations',
  capability_issuance_log: '0028: tenant_capability_issue, SECURITY DEFINER as the owner, logs every issuance and refusal, including for unknown organizations',
};

/** The roles a request or a job handler runs as. PUBLIC is every role, so a policy for it reaches them too. */
const APPLICATION_ROLES = ['telesphoros_app', 'telesphoros_worker'] as const;
const REACHES_APPLICATION = [...APPLICATION_ROLES, 'public'];
/** `tenant_id = (SELECT app_tenant())`, or the capability-bound `app_tenant_bound()`, as PostgreSQL prints it back. */
const TENANT_PREDICATE = /\(tenant_id = \( SELECT app_tenant(?:_bound)?\(\) AS app_tenant\)\)/;

/**
 * The only functions an application role may run that read the tenant or actor setting themselves. Each is a binding primitive: it compares the
 * setting with the capability, so a setting that names another organization binds nothing. Every other function takes the organization and the
 * person from these, so the capability check and the suspended-organization stop (0047) cannot be skipped by calling it with a setting.
 */
const READS_SETTING: Readonly<Record<string, string>> = {
  'app_actor()': '0028: the person behind the binding; reads the setting only in guc and dual mode with no capability, and refuses a setting that disagrees with the capability',
  'app_capability_version()': '0031: the membership version of the capability; refuses a setting that disagrees with the capability',
  'app_tenant_bound()': '0047: the organization behind the binding, as app_actor(); app_tenant() reads it and adds the active check',
};
/** Functions in `public` that an application role may execute and whose body reads `app.current_tenant_id` or `app.current_actor`. */
const SETTING_READERS = `SELECT DISTINCT p.oid::regprocedure::text AS fn
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.prosrc ~ $1
   AND EXISTS (SELECT 1 FROM unnest($2::text[]) r(rolname) WHERE has_function_privilege(r.rolname, p.oid, 'EXECUTE'))
 ORDER BY 1`;
const READS_TENANT_OR_ACTOR = String.raw`current_setting\(\s*'app\.(current_tenant_id|current_actor)'`;

interface TenantTable {
  relname: string;
  owner: string;
  rls: boolean;
  forced: boolean;
}
interface Policy {
  tablename: string;
  policyname: string;
  permissive: string;
  roles: string[];
  cmd: string;
  qual: string | null;
  with_check: string | null;
}

let pg: EphemeralDatabase;
let tables: TenantTable[];
let policies: Policy[];
const q = <T = Record<string, unknown>>(sql: string, values: unknown[] = []) => withAdmin(pg.adminUrl, async (c: Client) => (await c.query(sql, values)).rows as T[]);

const TENANT_RELATIONS = `SELECT c.oid, c.relname, c.relkind, c.reloptions, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
  FROM pg_class c
 WHERE c.relnamespace = 'public'::regnamespace
   AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND a.attnum > 0 AND NOT a.attisdropped)`;

beforeAll(async () => {
  pg = await createEphemeralDatabase();
  tables = await q<TenantTable>(`SELECT relname, owner, rls, forced FROM (${TENANT_RELATIONS}) t WHERE relkind IN ('r', 'p') ORDER BY relname`);
  policies = await q<Policy>(
    `SELECT tablename, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY tablename, policyname`,
    [tables.map((t) => t.relname)],
  );
});
afterAll(async () => {
  await pg.drop();
});

const reachesApplication = (p: Policy) => p.roles.some((role) => REACHES_APPLICATION.includes(role));
/**
 * Every expression the policy has must require the caller's tenant: it contains the predicate and no OR, so the predicate cannot be one of
 * two ways in. A policy with no expression at all is not bound.
 */
const tenantBound = (p: Pick<Policy, 'qual' | 'with_check'>): boolean => {
  const expressions = [p.qual, p.with_check].filter((e): e is string => e !== null);
  return expressions.length > 0 && expressions.every((e) => TENANT_PREDICATE.test(e) && !/\bOR\b/.test(e));
};

describe('tenant isolation holds for every table with a tenant_id column, whichever migration added it', () => {
  it('finds the tenant tables itself (a floor, so an empty query cannot pass)', () => {
    expect(tables.length).toBeGreaterThanOrEqual(60);
    expect(tables.map((t) => t.relname)).toEqual(expect.arrayContaining(['patients', 'reports', 'evaluations', 'ledger_events', 'tenant_memberships']));
  });

  it('row-level security is enabled on every one', () => {
    expect(tables.filter((t) => !t.rls).map((t) => t.relname)).toEqual([]);
  });

  it('and forced on every one, except the named tables, each with its reason', () => {
    for (const reason of Object.values(NOT_FORCED)) expect(reason).toMatch(/^\d{4}: \S/);
    // Both directions at once: a new unforced table fails, and so does an exception that is no longer needed.
    expect(tables.filter((t) => !t.forced).map((t) => t.relname)).toEqual(Object.keys(NOT_FORCED).sort());
  });

  it('no application role owns one, is a superuser or bypasses row-level security', async () => {
    expect(tables.filter((t) => (APPLICATION_ROLES as readonly string[]).includes(t.owner)).map((t) => t.relname)).toEqual([]);
    const roles = await q<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = ANY($1) ORDER BY rolname`,
      [[...APPLICATION_ROLES]],
    );
    expect(roles).toEqual(APPLICATION_ROLES.map((rolname) => ({ rolname, rolsuper: false, rolbypassrls: false })));
  });

  it("every granting policy that reaches an application role requires the caller's tenant in each of its expressions", () => {
    // A restrictive policy narrows and never grants, so only permissive ones are judged.
    const reaching = policies.filter((p) => p.permissive === 'PERMISSIVE' && reachesApplication(p));
    expect(reaching.length).toBeGreaterThanOrEqual(40);
    expect(reaching.filter((p) => !tenantBound(p)).map((p) => `${p.tablename}.${p.policyname}`)).toEqual([]);
  });

  it('a table an application role may touch has a policy for that role, so its access is a stated tenant rule and not an accident', async () => {
    const granted = await q<{ relname: string; rolname: string }>(
      `SELECT c.relname, r.rolname FROM pg_class c CROSS JOIN pg_roles r
        WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY($1) AND r.rolname = ANY($2)
          AND has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE') ORDER BY c.relname, r.rolname`,
      [tables.map((t) => t.relname), [...APPLICATION_ROLES]],
    );
    expect(granted.length).toBeGreaterThanOrEqual(30);
    const without = granted.filter((g) => !policies.some((p) => p.tablename === g.relname && (p.roles.includes(g.rolname) || p.roles.includes('public'))));
    expect(without.map((g) => `${g.relname} for ${g.rolname}`)).toEqual([]);
  });

  it('a view that shows tenant_id runs as its caller, so the tables beneath it apply their own policies; no materialized view copies tenant rows', async () => {
    const views = await q<{ relname: string; relkind: string; reloptions: string[] | null }>(
      `SELECT relname, relkind, reloptions FROM (${TENANT_RELATIONS}) t WHERE relkind NOT IN ('r', 'p', 'i', 'I') ORDER BY relname`,
    );
    expect(views.map((v) => v.relname)).toContain('structured_report_findings');
    expect(views.filter((v) => v.relkind !== 'v' || !(v.reloptions ?? []).includes('security_invoker=true')).map((v) => v.relname)).toEqual([]);
  });

  it('no function an application role can run reads the tenant or actor setting itself, except the binding primitives, each with its reason', async () => {
    for (const reason of Object.values(READS_SETTING)) expect(reason).toMatch(/^\d{4}: \S/);
    const readers = await q<{ fn: string }>(SETTING_READERS, [READS_TENANT_OR_ACTOR, [...APPLICATION_ROLES]]);
    // Both directions, as for NOT_FORCED: a new reader fails, and so does a primitive that stopped reading the setting or was dropped.
    expect(readers.map((r) => r.fn)).toEqual(Object.keys(READS_SETTING).sort());
  });
});

/**
 * FR-010, over EVERY policy and function, whoever may use it (the checks above judge only what an application role can reach). Policies are already clean.
 * The functions listed here still read a setting; enforcement needs this list to hold the binding primitives alone, or a reason for each other one.
 */
describe('FR-010: what in the whole schema still reads the tenant or actor setting', () => {
  /** Not callable by an application role, so not in READS_SETTING: only the owner of security_event_append() may run it. */
  const INTERNAL_READERS: Readonly<Record<string, string>> = {
    'security_event_capability()': '0059: the organization and person of a security event; reads the settings only in guc and dual mode with no capability',
  };
  const ALL_READERS = `SELECT DISTINCT p.oid::regprocedure::text AS fn FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ $1 ORDER BY 1`;

  it('no policy for any role reads the setting', async () => {
    const all = await q<{ policy: string; text: string }>(
      `SELECT tablename || '.' || policyname AS policy, coalesce(qual, '') || coalesce(with_check, '') AS text FROM pg_policies`,
    );
    expect(all.length).toBeGreaterThanOrEqual(80);
    expect(all.filter((p) => /app\.current_(tenant_id|actor)/.test(p.text)).map((p) => p.policy)).toEqual([]);
  });

  it('only the binding primitives read it, among all functions', async () => {
    const readers = await q<{ fn: string }>(ALL_READERS, [READS_TENANT_OR_ACTOR]);
    expect(readers.map((r) => r.fn)).toEqual(Object.keys({ ...READS_SETTING, ...INTERNAL_READERS }).sort());
  });

  it('control: a reader that no application role may run is found here', async () => {
    const found = await withAdmin(pg.adminUrl, async (c: Client) => {
      await c.query('BEGIN');
      try {
        await c.query(
          `CREATE FUNCTION zz_control_private() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('app.current_tenant_id', true) $$; REVOKE ALL ON FUNCTION zz_control_private() FROM PUBLIC`,
        );
        return (await c.query<{ fn: string }>(ALL_READERS, [READS_TENANT_OR_ACTOR])).rows.map((r) => r.fn);
      } finally {
        await c.query('ROLLBACK');
      }
    });
    expect(found).toContain('zz_control_private()');
  });
});

describe('controls: the guard goes red on the mistakes it exists to catch', () => {
  // Each control makes its mistake inside a transaction that is rolled back, and runs the same queries the guard runs.
  const inRollback = <T>(setup: string, read: (c: Client) => Promise<T>) =>
    withAdmin(pg.adminUrl, async (c: Client) => {
      await c.query('BEGIN');
      try {
        await c.query(setup);
        return await read(c);
      } finally {
        await c.query('ROLLBACK');
      }
    });
  const unforcedIn = async (c: Client) =>
    (await c.query<TenantTable>(`SELECT relname, owner, rls, forced FROM (${TENANT_RELATIONS}) t WHERE relkind IN ('r', 'p') AND NOT forced ORDER BY relname`)).rows.map(
      (r) => r.relname,
    );

  it('a new tenant table without forced row-level security is found', async () => {
    const found = await inRollback('CREATE TABLE zz_control_new (id uuid PRIMARY KEY, tenant_id text NOT NULL); ALTER TABLE zz_control_new ENABLE ROW LEVEL SECURITY', unforcedIn);
    expect(found).toContain('zz_control_new');
    expect(found).not.toEqual(Object.keys(NOT_FORCED).sort());
  });

  it('a new tenant table with no row-level security at all is found', async () => {
    const found = await inRollback('CREATE TABLE zz_control_bare (id uuid PRIMARY KEY, tenant_id text NOT NULL)', async (c) =>
      (await c.query<{ relname: string }>(`SELECT relname FROM (${TENANT_RELATIONS}) t WHERE relkind IN ('r', 'p') AND NOT rls`)).rows.map((r) => r.relname),
    );
    expect(found).toEqual(['zz_control_bare']);
  });

  it('an exception that became forced no longer matches the list', async () => {
    const found = await inRollback('ALTER TABLE invitations FORCE ROW LEVEL SECURITY', unforcedIn);
    expect(found).not.toContain('invitations');
    expect(found).not.toEqual(Object.keys(NOT_FORCED).sort());
  });

  it('the rule accepts the two shapes the schema uses, alone or narrowed with AND', () => {
    const bound = '(tenant_id = ( SELECT app_tenant() AS app_tenant))';
    expect(tenantBound({ qual: bound, with_check: null })).toBe(true);
    expect(tenantBound({ qual: null, with_check: '(tenant_id = ( SELECT app_tenant_bound() AS app_tenant))' })).toBe(true);
    expect(tenantBound({ qual: `(${bound} AND (expires_at <= clock_timestamp()))`, with_check: null })).toBe(true);
    expect(tenantBound({ qual: null, with_check: null })).toBe(false);
  });

  it.each([
    ['open to every tenant', `CREATE POLICY zz_control ON patients FOR SELECT TO telesphoros_app USING (true)`],
    ['bound in USING but open in WITH CHECK', `CREATE POLICY zz_control ON patients FOR ALL TO telesphoros_app USING (tenant_id = (SELECT app_tenant())) WITH CHECK (true)`],
    ['tenant-bound OR something else', `CREATE POLICY zz_control ON patients FOR SELECT TO telesphoros_app USING (tenant_id = (SELECT app_tenant()) OR created_by = 'x')`],
    ['for PUBLIC', `CREATE POLICY zz_control ON patients FOR SELECT USING (true)`],
  ])('an application policy that is %s is not tenant-bound', async (_name, setup) => {
    const added = await inRollback(
      setup,
      async (c) =>
        (await c.query<Policy>(`SELECT tablename, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check FROM pg_policies WHERE policyname = 'zz_control'`)).rows,
    );
    expect(added).toHaveLength(1);
    const [policy] = added as [Policy];
    expect(reachesApplication(policy)).toBe(true);
    expect(tenantBound(policy)).toBe(false);
  });

  const readersIn = async (c: Client) => (await c.query<{ fn: string }>(SETTING_READERS, [READS_TENANT_OR_ACTOR, [...APPLICATION_ROLES]])).rows.map((r) => r.fn);
  const RAW_READER = `CREATE FUNCTION zz_control_reader() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('app.current_tenant_id', true) $$;
    REVOKE ALL ON FUNCTION zz_control_reader() FROM PUBLIC;`;

  it('a function the application can run that reads the setting itself is found', async () => {
    const found = await inRollback(`${RAW_READER} GRANT EXECUTE ON FUNCTION zz_control_reader() TO telesphoros_app;`, readersIn);
    expect(found).toContain('zz_control_reader()');
    expect(found).not.toEqual(Object.keys(READS_SETTING).sort());
  });

  it('the same function is not counted while no application role can run it (the privilege filter is real)', async () => {
    const found = await inRollback(RAW_READER, readersIn);
    expect(found).not.toContain('zz_control_reader()');
    expect(found).toEqual(expect.arrayContaining(Object.keys(READS_SETTING))); // and the primitives are still seen beside it
  });
});
