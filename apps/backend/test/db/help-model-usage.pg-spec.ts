import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import type { Database } from '../../src/db/database';
import { PostgresHelpCaps } from '../../src/help/help-caps';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { TestDatabase } from '../helpers/tenant-pass';

// Spec 053 C3b (help-lane.md FR-H10, migration 0078): the help lane's caps against a REAL database, called through the APPLICATION role, as the route calls them.
// The table is read as the administrator to see the counters. Synthetic organization ids only.
let pg: EphemeralDatabase;
let database: Database;

const organization = async (): Promise<string> => {
  const id = `tenant-help-${randomUUID().slice(0, 8)}`;
  await withAdmin(pg.adminUrl, (c) => c.query(`INSERT INTO tenants (id, display_name, created_by, changed_by) VALUES ($1, $1, 'test-help', 'test-help')`, [id]));
  return id;
};
async function used(scope: 'tenant' | 'fleet', key: string): Promise<number[]> {
  const { rows } = await withAdmin(pg.adminUrl, (c) => c.query<{ used: number }>('SELECT used FROM help_model_usage WHERE scope = $1 AND scope_key = $2', [scope, key]));
  return rows.map((r) => r.used);
}
const fleetUsed = async (): Promise<number> => (await used('fleet', 'fleet')).reduce((a, b) => a + b, 0);

beforeAll(async () => {
  pg = await createEphemeralDatabase();
  database = new TestDatabase({ url: pg.appUrl, ssl: 'disable' });
});
afterAll(async () => {
  await database.onModuleDestroy();
  await pg.drop();
});

describe('help_model_admit, through PostgresHelpCaps', () => {
  it("admits up to the organization's daily cap, then refuses, counting each admitted call once in its row and the fleet's", async () => {
    const org = await organization();
    const caps = new PostgresHelpCaps(database, { tenantDaily: 2, fleetMonthly: 100000 });
    const before = await fleetUsed();
    expect([await caps.admit(org, 'person-a'), await caps.admit(org, 'person-a'), await caps.admit(org, 'person-a')]).toEqual([true, true, false]);
    expect(await used('tenant', org)).toEqual([2]);
    expect(await fleetUsed()).toBe(before + 2);
  });

  it('shares the fleet cap across organizations', async () => {
    const [first, second] = [await organization(), await organization()];
    const caps = new PostgresHelpCaps(database, { tenantDaily: 100, fleetMonthly: (await fleetUsed()) + 1 });
    expect(await caps.admit(first, 'person-a')).toBe(true);
    expect(await caps.admit(second, 'person-b')).toBe(false);
    expect(await used('tenant', second)).toEqual([0]);
  });

  it('admits exactly one of two calls racing for the last place', async () => {
    const org = await organization();
    const caps = new PostgresHelpCaps(database, { tenantDaily: 1, fleetMonthly: 100000 });
    const results = await Promise.all([caps.admit(org, 'person-a'), caps.admit(org, 'person-b')]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await used('tenant', org)).toEqual([1]);
  });

  it('admits nothing with a cap of 0, without touching the table', async () => {
    const org = await organization();
    expect(await new PostgresHelpCaps(database, { tenantDaily: 0, fleetMonthly: 100000 }).admit(org, 'person-a')).toBe(false);
    expect(await used('tenant', org)).toEqual([]);
  });
});

describe('what the application login may do', () => {
  it('cannot read, write or lower a counter directly: only the function reaches the table', async () => {
    const org = await organization();
    await new PostgresHelpCaps(database, { tenantDaily: 5, fleetMonthly: 100000 }).admit(org, 'person-a');
    for (const sql of ['SELECT * FROM help_model_usage', `UPDATE help_model_usage SET used = 0`, `DELETE FROM help_model_usage`]) {
      await expect(database.withTenant(org, (c) => c.query(sql), { actor: 'person-a' })).rejects.toMatchObject({ code: '42501' });
    }
    expect(await used('tenant', org)).toEqual([1]);
  });

  it('takes the organization from the binding only: unbound, the function refuses; a negative cap is refused', async () => {
    const client = new Client({ connectionString: pg.appUrl });
    await client.connect();
    try {
      await expect(client.query('SELECT public.help_model_admit(1, 1)')).rejects.toMatchObject({ code: '42501' });
    } finally {
      await client.end();
    }
    const org = await organization();
    await expect(database.withTenant(org, (c) => c.query('SELECT public.help_model_admit(-1, 1)'), { actor: 'person-a' })).rejects.toMatchObject({ code: '22023' });
  });
});
