import { Logger } from '@nestjs/common';
import type { Client, Pool, PoolClient } from 'pg';
import type { Database } from '../../src/db/database';
import { LedgerVerifier } from '../../src/ledger/verifier';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { TestDatabase } from '../helpers/tenant-pass';

/**
 * A connection dropped while a transaction is using it. The driver emits `error` on that connection; with nobody listening, the process ends, and every
 * other request with it. Jest reports such an error as a failure of the running test, and the listener counts below say the same without relying on that.
 */
let pg: EphemeralDatabase;
let db: Database;
let verifier: LedgerVerifier;
beforeAll(async () => {
  pg = await createEphemeralDatabase();
  db = new TestDatabase({ url: pg.appUrl, ssl: 'disable', max: 1 }); // one connection: the next call cannot avoid a dead one left in the pool
  verifier = LedgerVerifier.connect(pg.verifierUrl);
});
afterAll(async () => {
  await db.onModuleDestroy();
  await verifier.close();
  await pg.drop();
});
afterEach(() => jest.restoreAllMocks());

type Queryable = { query(sql: string): Promise<{ rows: Record<string, unknown>[] }> };
const pidOf = async (c: Queryable) => Number((await c.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid);
const terminate = (pid: number) => withAdmin(pg.adminUrl, (c) => c.query('SELECT pg_terminate_backend($1)', [pid]));

/** The connection goes while the request is doing something else, and the driver has noticed before the next statement. */
const droppedBetweenStatements = async (c: Queryable) => {
  const pid = await pidOf(c);
  const gone = new Promise((resolve) => (c as unknown as Client).once('end', () => resolve(undefined)));
  await terminate(pid);
  await gone;
  await c.query('SELECT 1');
};
/** The connection goes while PostgreSQL is running the request's statement. */
const droppedDuringAStatement = async (c: Queryable) => {
  const pid = await pidOf(c);
  const running = c.query('SELECT pg_sleep(4)');
  running.catch(() => undefined); // awaited below; this only says it has an owner meanwhile
  await withAdmin(pg.adminUrl, async (admin) => {
    const active = () => admin.query(`SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND state = 'active' AND query LIKE '%pg_sleep%'`, [pid]);
    while ((await active()).rowCount === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
  });
  await running;
};

describe.each([
  ['between two statements', droppedBetweenStatements],
  ['during a statement', droppedDuringAStatement],
])('a connection dropped %s', (_when, drop) => {
  it.each([
    ['withTenant', (work: (c: Queryable) => Promise<unknown>) => db.withTenant('lost-org', (c) => work(c))],
    ['withCatalog', (work: (c: Queryable) => Promise<unknown>) => db.withCatalog((c) => work(c))],
  ])('%s: that work fails, the loss is logged once without the driver message, and the next call works', async (_name, run) => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await expect(run(drop)).rejects.toThrow();
    const lost = logged.mock.calls.filter(([entry]) => (entry as { event?: string }).event === 'database-connection-lost');
    expect(lost).toHaveLength(1);
    expect(lost[0]![1]).toBe('A database connection was lost');
    expect(await run(async (c) => (await c.query('SELECT 42 AS answer')).rows[0]!.answer)).toBe(42);
  });
});

it('a connection dropped in the middle of a ledger walk fails that walk, and the next walk works', async () => {
  const pool = (verifier as unknown as { pool: Pool }).pool;
  pool.once('acquire', (client: PoolClient) => {
    const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
    // The walk's first statement waits until its connection is gone.
    client.query = (async (...args: unknown[]) => {
      client.query = query as typeof client.query;
      const gone = new Promise((resolve) => (client as unknown as Client).once('end', () => resolve(undefined)));
      await terminate((client as unknown as { processID: number }).processID);
      await gone;
      return query(...args);
    }) as typeof client.query;
  });
  await expect(verifier.verify('lost-org')).rejects.toThrow();
  expect((await verifier.verify('lost-org')).status).toBe('ok');
});
