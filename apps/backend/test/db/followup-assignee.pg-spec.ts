import { createHash, randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { migrateDown, migrateUp } from '../../src/db/migrator';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { registerTenantRow } from '../helpers/membership';
import { revertThrough } from '../helpers/migration-history';

/**
 * Migrations 0083 and 0084 (DATA-01 slice 5 readiness): clinician_current_in_tenant, the question a reminder asks about the colleague it is assigned to, and
 * reverting both migrations. The reminder itself is tested through the API in patient-followups.e2e-spec.ts. Data is synthetic.
 */
jest.setTimeout(60_000);

let db: EphemeralDatabase;
const owner = <T>(work: (c: Client) => Promise<T>) => withAdmin(db.adminUrl, work);

async function capability(tenant: string, sub: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await owner((c) =>
    c.query(
      `INSERT INTO tenant_capabilities (token_hash, tenant_id, sub, membership_version, purpose, issued_at, expires_at)
       VALUES ($1, $2, $3, 1, 'request', now(), now() + interval '60 seconds')`,
      [createHash('sha256').update(token, 'utf8').digest(), tenant, sub],
    ),
  );
  return token;
}

/** Opens a transaction on the application login, with this capability when one is given, and rolls it back. */
async function asApp<T>(token: string | undefined, work: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: db.appUrl });
  await c.connect();
  try {
    await c.query('BEGIN');
    if (token) await c.query(`SELECT set_config('app.capability', $1, true)`, [token]);
    return await work(c);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
}
const current = (token: string | undefined, sub: string | null) =>
  asApp(token, async (c) => (await c.query<{ answer: boolean }>('SELECT clinician_current_in_tenant($1) AS answer', [sub])).rows[0]!.answer);

beforeAll(async () => {
  db = await createEphemeralDatabase();
  await owner(async (c) => {
    for (const tenant of ['org-alpha', 'org-beta', 'org-paused']) await registerTenantRow(c, tenant);
    for (const [tenant, sub, status, role] of [
      ['org-alpha', 'alice', 'active', 'clinician'],
      ['org-alpha', 'carol', 'active', 'clinician'],
      ['org-alpha', 'gone', 'removed', 'clinician'],
      ['org-alpha', 'reviewer', 'active', 'reviewer'],
      ['org-beta', 'bob', 'active', 'clinician'],
      ['org-paused', 'pat', 'active', 'clinician'],
      ['org-paused', 'pia', 'active', 'clinician'],
    ]) {
      await c.query(`INSERT INTO tenant_memberships (tenant_id, sub, status, roles, changed_by) VALUES ($1, $2, $3, ARRAY[$4], 'test')`, [tenant, sub, status, role]);
    }
  });
});
afterAll(() => db.drop());

describe('clinician_current_in_tenant (0083)', () => {
  it('says yes for a colleague and for oneself, and no for anyone who is not an active clinician of the same organization', async () => {
    const alice = await capability('org-alpha', 'alice');
    const answers = Object.fromEntries(await Promise.all(['alice', 'carol', 'gone', 'reviewer', 'bob', 'nobody'].map(async (sub) => [sub, await current(alice, sub)])));
    expect(answers).toEqual({ alice: true, carol: true, gone: false, reviewer: false, bob: false, nobody: false });
    expect(await current(alice, null)).toBe(false);
    expect(await current(await capability('org-beta', 'bob'), 'bob')).toBe(true); // control: bob is a clinician, in org-beta
  });

  it('says no with no capability, and for a suspended organization (control: it said yes before)', async () => {
    expect(await current(undefined, 'carol')).toBe(false);
    const pat = await capability('org-paused', 'pat');
    expect(await current(pat, 'pia')).toBe(true);
    await owner((c) => c.query(`UPDATE tenants SET status = 'suspended', changed_by = 'test' WHERE id = 'org-paused'`));
    expect(await current(pat, 'pia')).toBe(false);
  });

  it('holds the colleague in place until the transaction ends: a removal waits for it', async () => {
    const remove = () =>
      owner(async (c) => {
        await c.query(`SET lock_timeout = '300ms'`);
        await c.query('BEGIN');
        await c.query(`UPDATE tenant_memberships SET status = 'removed', changed_by = 'test' WHERE tenant_id = 'org-alpha' AND sub = 'carol'`);
        await c.query('ROLLBACK');
      });
    await asApp(await capability('org-alpha', 'alice'), async (c) => {
      await c.query(`SELECT clinician_current_in_tenant('carol')`);
      await expect(remove()).rejects.toMatchObject({ code: '55P03' });
    });
    await remove(); // control: the lock went with the transaction
  });

  it('is callable by the application login only', async () => {
    const callers = await owner(
      async (c) =>
        (
          await c.query(
            `SELECT r.rolname FROM pg_roles r WHERE r.rolname LIKE 'telesphoros\\_%' AND NOT r.rolcanlogin AND NOT r.rolsuper
                AND has_function_privilege(r.oid, 'public.clinician_current_in_tenant(text)', 'EXECUTE')
                AND r.oid <> (SELECT proowner FROM pg_proc WHERE oid = 'public.clinician_current_in_tenant(text)'::regprocedure) ORDER BY 1`,
          )
        ).rows,
    );
    expect(callers).toEqual([{ rolname: 'telesphoros_app' }]);
  });
});

describe('reverting 0084 and 0083', () => {
  const BODIES = ['patient_followups_check()', 'file_verification_target(uuid,text)', 'file_verification_stale(uuid,text,integer,integer)'];
  const bodies = () =>
    owner(async (c) =>
      (
        await c.query<{ h: string }>(
          `SELECT md5(p.prosrc) AS h FROM unnest($1::text[]) WITH ORDINALITY s(f, n) JOIN pg_proc p ON p.oid = ('public.' || s.f)::regprocedure ORDER BY s.n`,
          [BODIES],
        )
      ).rows.map((r) => r.h),
    );
  const BEFORE = ['ed2afd17d3d9e7748dd550e1f939a3d2', 'b0ca6f0349c3b34bdadc2b0f0bf62ada', '5fd21c78e53cf859943ef90a4d15e834'];

  it('gives back the 0067, 0024 and 0035 bodies byte for byte, refuses bodies it was not written against, and re-applies to the same end', async () => {
    const applied = await bodies();
    const { steps, reverted } = revertThrough('followup_assignee_current');
    expect(await owner((c) => migrateDown(c, steps))).toEqual(reverted);
    expect(await bodies()).toEqual(BEFORE);
    expect(await owner(async (c) => (await c.query(`SELECT to_regprocedure('public.clinician_current_in_tenant(text)') AS f`)).rows)).toEqual([{ f: null }]);

    const definition = (f: string) => owner(async (c) => (await c.query<{ d: string }>('SELECT pg_get_functiondef($1::regprocedure) AS d', [`public.${f}`])).rows[0]!.d);
    const followup = await definition(BODIES[0]!);
    await owner((c) => c.query(followup.replace('RETURN NEW;', 'RETURN NEW; -- edited by hand')));
    await expect(owner((c) => migrateUp(c))).rejects.toThrow(/Migration 0083 expects the 0067 body/);
    await owner((c) => c.query(followup));

    const target = await definition(BODIES[1]!);
    await owner((c) => c.query(target.replace('DECLARE h record;', 'DECLARE h record; -- edited by hand')));
    await expect(owner((c) => migrateUp(c))).rejects.toThrow(
      /Migration 0084 expects the 0024 and 0035 bodies and found another in: public\.file_verification_target\(uuid,text\)\./,
    );
    await owner((c) => c.query(target));

    await owner((c) => migrateUp(c));
    expect(await bodies()).toEqual(applied);
  });
});
