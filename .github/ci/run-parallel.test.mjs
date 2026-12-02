import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseTasks, runParallel } from './run-parallel.mjs';

const script = fileURLToPath(new URL('./run-parallel.mjs', import.meta.url));

test('parseTasks parses labeled commands and rejects empty or malformed input', () => {
  assert.deepEqual(parseTasks('# comment\n\nA :: echo a\nB :: echo b\n'), [
    { label: 'A', command: 'echo a' },
    { label: 'B', command: 'echo b' },
  ]);
  for (const bad of ['', '   \n# only comment', 'missing separator', ' :: echo a', 'A :: ']) {
    assert.throws(() => parseTasks(bad), JSON.stringify(bad));
  }
});

test('runParallel runs tasks concurrently and fails closed when any task exits non-zero or fails a pipeline', async () => {
  const ok = await runParallel([
    { label: 'one', command: 'echo one' },
    { label: 'two', command: 'echo two' },
  ]);
  assert.equal(ok.failed, 0);
  assert.equal(ok.results.length, 2);

  const fail = await runParallel([
    { label: 'pass', command: 'echo ok' },
    { label: 'fail', command: 'exit 17' },
    { label: 'pipefail', command: '(exit 9) | cat' },
  ]);
  assert.equal(fail.failed, 2);
  assert.equal(fail.results[1].code, 17);
  assert.equal(fail.results[2].code, 9);
});

test('CLI exits 0 when all tasks succeed and 1 when any task fails', () => {
  const good = spawnSync(process.execPath, [script], { input: 'A :: echo a\nB :: echo b\n', encoding: 'utf8' });
  assert.equal(good.status, 0);
  const bad = spawnSync(process.execPath, [script], { input: 'A :: echo a\nB :: exit 1\n', encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /1 parallel task\(s\) failed/);
});
