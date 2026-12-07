import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// Spec 020 E1b/E2 (T207):
// - `use_grants`, `use_grant_validations`, `use_withdrawals`, `use_restrictions`, `use_eligibility`, and `use_eligibility_lock`
//   still have NO writer in the product (E3 waits for counsel's form).
// - `tenant_use_terms` is written ONLY by the Spec 020 E2 operator CLI (`pg-tenant-use-terms-admin.ts` / `tenant-use-terms-cli.ts`,
//   dispatched from `db/cli.ts`), never by any HTTP controller, route, NestJS module, service, worker, or tenant administrator.
// The three files that REGISTER the tables with the ledger are the only other files allowed to name them.
const ROOT = resolve(__dirname, '../../../..');
const NON_E2_NAMES = /\b(use_grants|use_grant_validations|use_withdrawals|use_restrictions|use_eligibility|use_eligibility_lock)\b/;
const TERMS_NAME = /\btenant_use_terms\b/;
const REGISTRATION = new Set(['apps/backend/src/db/append-only-tables.ts', 'apps/backend/src/ledger/ledger-types.ts', 'apps/backend/src/ledger/projections.ts']);
const E2_OPERATOR_CLI = new Set([
  'apps/backend/src/use-eligibility/pg-tenant-use-terms-admin.ts',
  'apps/backend/src/use-eligibility/tenant-use-terms-cli.ts',
  'apps/backend/src/use-eligibility/tenant-use-terms.ts',
  'apps/backend/src/db/cli.ts',
]);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.next', '.git', '.turbo', 'test', 'tests', 'migrations', 'docs', 'specs', 'data', 'knowledge']);
const SOURCE = /\.(ts|tsx|js|cjs|mjs|sh|sql|ya?ml|json)$/;
const TEST_FILE = /\.(spec|e2e-spec|pg-spec|test)\.[cm]?[jt]sx?$/;

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const path = join(dir, entry);
    const info = statSync(path);
    if (info.isDirectory()) yield* sources(path);
    else if (SOURCE.test(entry) && !TEST_FILE.test(entry)) yield path;
  }
}

describe('the use-eligibility records stay confined to authorized writers (Spec 020 T207 / E2)', () => {
  const files = ['apps', 'packages', 'scripts', 'infrastructure', 'sidecars', 'ml'].flatMap((top) => {
    try {
      return [...sources(join(ROOT, top))];
    } catch {
      return [];
    }
  });

  it('reads a real tree (control: the scan covers the backend and the worker)', () => {
    const rel = files.map((f) => relative(ROOT, f));
    expect(rel).toContain('apps/backend/src/ledger/ledger-types.ts');
    expect(rel.some((f) => f.startsWith('apps/worker/'))).toBe(true);
    expect(rel.length).toBeGreaterThan(200);
  });

  it('finds no mention of non-E2 tables or the policy function outside the three ledger registrations', () => {
    const mentions = files.map((f) => relative(ROOT, f)).filter((f) => NON_E2_NAMES.test(readFileSync(join(ROOT, f), 'utf8')) && !REGISTRATION.has(f));
    expect(mentions).toEqual([]);
  });

  it('confines tenant_use_terms to the three ledger registrations and the E2 operator CLI', () => {
    const mentions = files.map((f) => relative(ROOT, f)).filter((f) => TERMS_NAME.test(readFileSync(join(ROOT, f), 'utf8')) && !REGISTRATION.has(f) && !E2_OPERATOR_CLI.has(f));
    expect(mentions).toEqual([]);
  });

  it('the registrations themselves do mention them (control: the patterns can match)', () => {
    for (const f of REGISTRATION) {
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text).toMatch(NON_E2_NAMES);
      expect(text).toMatch(TERMS_NAME);
    }
  });

  it('no HTTP controller, route, or NestJS module exists for any use-eligibility table', () => {
    const rel = files.map((f) => relative(ROOT, f));
    expect(rel.filter((f) => /use-(grant|withdrawal|restriction|eligibility)|tenant-use-terms/.test(f) && !E2_OPERATOR_CLI.has(f))).toEqual([]);
    for (const f of E2_OPERATOR_CLI) {
      if (f === 'apps/backend/src/db/cli.ts') continue;
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text).not.toMatch(/@Controller|@Injectable|@Module/);
    }
  });
});
