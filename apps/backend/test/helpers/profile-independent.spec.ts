import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, resolve } from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const helper = require('./profile-independent.cjs') as {
  profileIndependentSpecs: (io?: { root?: string; exists?: (p: string) => boolean; read?: (p: string) => string; list?: (d: string) => string[] }) => string[];
  code: (text: string) => string;
  PROFILE_SWITCH: RegExp;
  STORE_HELPER: string;
};

const BACKEND = resolve(__dirname, '../..');
const REPO = resolve(BACKEND, '../..');

/** profileIndependentSpecs over an in-memory tree: paths relative to a synthetic root, as written in `files`. */
function independent(files: Record<string, string>): string[] {
  const root = '/synthetic';
  const at = (p: string) => posix.relative(root, p);
  return helper.profileIndependentSpecs({
    root,
    exists: (p) => at(p) in files,
    read: (p) => files[at(p)],
    list: (dir) =>
      Object.keys(files)
        .filter((f) => posix.dirname(f) === at(dir))
        .map((f) => posix.basename(f)),
  });
}

const plain = "import { pool } from '../helpers/database';\nit('runs', () => expect(pool).toBeDefined());\n";
const base = { 'test/helpers/database.ts': 'export const pool = process.env.TEST_DATABASE_URL;\n', 'test/helpers/app.ts': 'export const app = 1;\n' };

describe('which database and S3 specs the memory profile leaves to the PostgreSQL profiles', () => {
  it('leaves out a spec whose whole closure never looks at the profile', () => {
    expect(independent({ ...base, 'test/db/plain.pg-spec.ts': plain, 'test/object-storage/plain.s3-spec.ts': plain })).toEqual([
      'test/db/plain.pg-spec.ts',
      'test/object-storage/plain.s3-spec.ts',
    ]);
  });

  // Each control turns the same plain spec into one that must still run in the memory profile.
  it.each([
    ['reads TEST_STORAGE itself', `${plain}const pg = process.env.TEST_STORAGE === 'postgres';\n`, {}],
    ['reads TEST_OBJECT_STORAGE itself', `${plain}const s3 = process.env['TEST_OBJECT_STORAGE'];\n`, {}],
    ['builds the application through test/helpers/app.ts', `${plain}import { app } from '../helpers/app';\n`, {}],
    [
      'loads a file that loads a reader',
      `${plain}import { x } from '../helpers/a';\n`,
      { 'test/helpers/a.ts': "export { x } from './b';\n", 'test/helpers/b.ts': 'export const x = process.env.TEST_STORAGE;\n' },
    ],
    ['mocks a module that reads the switch', `${plain}jest.mock('../helpers/a');\n`, { 'test/helpers/a.ts': 'export const x = process.env.TEST_STORAGE;\n' }],
    ['requires a file that cannot be resolved', `${plain}const gone = require('../helpers/missing');\n`, {}],
    ['requires a computed path', `${plain}const m = require(join(__dirname, name));\n`, {}],
    ['imports a computed path', `${plain}const m = await import(process.env.TLS_MODULE);\n`, {}],
    ['hides a computed require behind a glob in a string', `${plain}const g = '**/*.ts'; const m = require(g);\n`, {}],
    [
      'loads a cycle that contains a reader',
      `${plain}import '../helpers/a';\n`,
      { 'test/helpers/a.ts': "import './b';\n", 'test/helpers/b.ts': "import './a';\nprocess.env.TEST_STORAGE;\n" },
    ],
  ])('keeps a spec that %s', (_why, spec, extra) => {
    expect(independent({ ...base, ...extra, 'test/db/control.pg-spec.ts': spec })).toEqual([]);
  });

  it.each([
    ['names import ( in a comment', `// the env is read by import (it is loaded on its own)\n${plain}`],
    ['names require( in a block comment', `/* require(somewhere) */\n${plain}`],
    ['imports a package', `${plain}import { Client } from 'pg';\n`],
    ['loads a cycle without a reader', `${plain}import '../helpers/a';\n`],
  ])('does not keep a spec that only %s', (_why, spec) => {
    const files = { ...base, 'test/helpers/a.ts': "import './b';\n", 'test/helpers/b.ts': "import './a';\n", 'test/db/control.pg-spec.ts': spec };
    expect(independent(files)).toEqual(['test/db/control.pg-spec.ts']);
  });

  it('judges a spec that enters a cycle from another side the same way', () => {
    // a -> b -> a, and a also loads a reader. The spec through a is judged first; the one through b must not inherit a half-walked answer.
    const cycle = { 'test/helpers/a.ts': "import './b';\nimport './reader';\n", 'test/helpers/b.ts': "import './a';\n", 'test/helpers/reader.ts': 'process.env.TEST_STORAGE;\n' };
    const files = { ...base, ...cycle, 'test/db/1-through-a.pg-spec.ts': `${plain}import '../helpers/a';\n`, 'test/db/2-through-b.pg-spec.ts': `${plain}import '../helpers/b';\n` };
    expect(independent(files)).toEqual([]);
  });

  it('blanks comments but keeps strings whole', () => {
    expect(helper.code('a // b\nc /* d */ e \'//\' "/*" `*/`')).toBe('a \nc   e \'//\' "/*" `*/`');
  });

  describe('on this repository', () => {
    const left = new Set(helper.profileIndependentSpecs());
    const specs = (dir: string, suffix: string) =>
      readdirSync(join(BACKEND, dir))
        .filter((n) => n.endsWith(suffix))
        .map((n) => `${dir}/${n}`);
    const all = [...specs('test/db', '.pg-spec.ts'), ...specs('test/object-storage', '.s3-spec.ts')];

    it('keeps every spec that reads a switch or builds the application, and leaves the rest', () => {
      for (const spec of all) {
        const text = readFileSync(join(BACKEND, spec), 'utf8');
        if (helper.PROFILE_SWITCH.test(text) || /from '\.\.\/helpers\/app'/.test(text)) expect({ spec, left: left.has(spec) }).toEqual({ spec, left: false });
      }
      // The recovery measurements are recorded per profile (service-evidence.mjs); the PostgreSQL-only specs say so in the memory run.
      for (const spec of ['application-recovery', 'evidence-catalogue', 'independent-recovery', 'access-review', 'use-eligibility', 'tls'])
        expect({ spec, left: left.has(`test/db/${spec}.pg-spec.ts`) }).toEqual({ spec, left: false });
      expect(left.has('test/db/migrations.pg-spec.ts')).toBe(true);
      expect(left.size).toBeGreaterThan(all.length / 2);
    });

    // The walk follows relative imports only. A package (resolved through moduleNameMapper) or a process a spec starts could read a switch
    // unseen, so the files outside the specs that read one are pinned: a new one must be reviewed against profile-independent.cjs first.
    it('pins the files outside the specs that read a switch', () => {
      const readers: string[] = [];
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else if (/\.(?:[cm]?[jt]s|sh)$/.test(name) && !/\.(?:spec|e2e-spec|pg-spec|s3-spec)\.ts$/.test(name) && helper.PROFILE_SWITCH.test(readFileSync(path, 'utf8')))
            readers.push(relative(REPO, path));
        }
      };
      for (const dir of ['apps', 'packages', 'scripts', 'tests']) walk(join(REPO, dir));
      expect(readers.sort()).toEqual([
        'apps/backend/jest.config.js',
        `apps/backend/${helper.STORE_HELPER}`,
        'apps/backend/test/helpers/profile-independent.cjs',
        'apps/backend/test/workflow/openemr.workflow.ts', // the OpenEMR workflow run, not a database or S3 spec
        'tests/smart-pilot/openemr/verify-workflow.cjs',
        'scripts/check-without-reader.sh',
        'scripts/readiness/local-load.cjs',
        'scripts/test-fixtures/lifecycle.test.cjs',
      ]);
    });
  });
});
