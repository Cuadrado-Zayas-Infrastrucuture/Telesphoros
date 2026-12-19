import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * T026 (specs/001-tenant-capability): nothing in the API may reach an organization's data outside a request, because only a request has a capability.
 * Work that starts by itself starts from one of these constructs, so every file that has one is named here with what it does. A new one fails until
 * someone has looked at it. The evaluation worker is a separate process with its own login and its own capability (tasks.md, R3).
 */
const STARTS_BY_ITSELF = /\b(OnModuleInit|OnApplicationBootstrap|setInterval|setImmediate)\b|@(Cron|Interval|Timeout)\(/;
const KNOWN: Readonly<Record<string, string>> = {
  'lab-reports/pipeline-switch.ts': 'at start: asks the object store whether it keeps versions; no database',
  'ledger/ledger-monitor.ts': 'the ledger watch: the verifier login, which the tenant policies do not bind, never the application login',
  'rate-limit/rate-limit.service.ts': 'forgets old counters in memory; no database',
  'reports/intake/stage.ts': 'the upload deadline, inside the request that stages the file; no database',
};
const SRC = join(__dirname, '..', 'src');
const sources = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name.endsWith('.ts') && !f.name.endsWith('.spec.ts'))
  .map((f) => join(f.parentPath, f.name));
const code = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

it('names every file of the API that starts work by itself, and none of them opens a tenant transaction', () => {
  expect(sources.length).toBeGreaterThan(200);
  const found = sources.filter((file) => STARTS_BY_ITSELF.test(code(file))).map((file) => relative(SRC, file));
  expect(found.sort()).toEqual(Object.keys(KNOWN).sort());
  expect(found.filter((file) => /\.withTenant\(/.test(code(join(SRC, file))))).toEqual([]);
});
