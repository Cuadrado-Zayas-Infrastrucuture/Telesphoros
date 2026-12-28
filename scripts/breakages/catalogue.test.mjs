// Run with: node --test scripts/breakages/catalogue.test.mjs   (part of pnpm test:scripts)
// A deliberate breakage whose text has moved cannot be applied, so it silently stops proving that its test can fail (15 of 82 had, by 2026-12-22).
// This reads files only: it applies no breakage and runs no test of the catalogue. Each rule has a planted stale entry below that must be reported.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const catalogue = JSON.parse(readFileSync(join(here, 'catalogue.json'), 'utf8'));

/** Package name to its directory, for the packages a command can name with --filter. */
const packageDirs = new Map(
  ['apps', 'packages']
    .flatMap((group) => readdirSync(join(root, group)).map((name) => join(group, name)))
    .filter((dir) => existsSync(join(root, dir, 'package.json')))
    .map((dir) => [JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')).name, dir]),
);

/** What stops an entry from running, in words; empty when nothing does. */
function problems(entry) {
  const found = [];
  const path = join(root, entry.file);
  if (!existsSync(path)) found.push(`${entry.id}: ${entry.file} does not exist`);
  else {
    // Counted exactly as run.mjs counts it.
    const count = readFileSync(path, 'utf8').split(entry.find).length - 1;
    if (count !== 1) found.push(`${entry.id}: its find text occurs ${count} times in ${entry.file}, not once`);
  }
  const dir = packageDirs.get(entry.command.match(/--filter (\S+)/)?.[1]);
  const tests = entry.command.match(/\S+[.-]spec\.tsx?|\S+\.test\.tsx?/g) ?? [];
  if (!dir || tests.length === 0) found.push(`${entry.id}: its command names no package or no test file`);
  else for (const file of tests) if (!existsSync(join(root, dir, file))) found.push(`${entry.id}: its test file ${dir}/${file} does not exist`);
  return found;
}

test('every breakage can still be applied: its find text occurs exactly once in its file, and its test file exists', () => {
  assert.ok(catalogue.length > 0, 'an empty catalogue proves nothing');
  assert.deepEqual(
    catalogue.flatMap(problems),
    [],
    'The code moved since these entries were written. Update or remove them: docs/verification/breakages.md, "When the code moves"',
  );
});

test('no two entries share an id, so --id runs exactly one', () => {
  const ids = catalogue.map((entry) => entry.id);
  assert.deepEqual(ids.filter((id, index) => ids.indexOf(id) !== index), []);
});

test('a stale entry is reported, for each way it can go stale (controls)', () => {
  const good = {
    id: 'CONTROL',
    file: 'scripts/breakages/run.mjs',
    find: 'const TIMEOUT_MS = 12 * 60 * 1000;',
    command: 'pnpm --filter @telesphoros/help-content exec vitest run src/help.test.ts',
  };
  assert.deepEqual(problems(good), [], 'the unbroken control must pass');
  const reported = (change) => problems({ ...good, ...change }).join('\n');
  assert.match(reported({ find: 'const TIMEOUT_MS = 13 * 60 * 1000;' }), /occurs 0 times/);
  assert.match(reported({ find: 'entry.find' }), /occurs [2-9] times/);
  assert.match(reported({ file: 'scripts/breakages/gone.mjs' }), /gone\.mjs does not exist/);
  assert.match(reported({ command: good.command.replace('help.test.ts', 'gone.test.ts') }), /test file packages\/help-content\/src\/gone\.test\.ts does not exist/);
  assert.match(reported({ command: 'pnpm --filter @telesphoros/gone exec vitest run src/help.test.ts' }), /names no package or no test file/);
  assert.match(reported({ command: 'pnpm --filter @telesphoros/help-content exec vitest run' }), /names no package or no test file/);
});
