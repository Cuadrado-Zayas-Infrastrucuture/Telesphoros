import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseConcurrency, parseTasks, runParallel } from './run-parallel.mjs';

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

test('parseConcurrency accepts positive integers and rejects invalid flags or values', () => {
  assert.equal(parseConcurrency([], 5), 5);
  assert.equal(parseConcurrency(['--concurrency', '2'], 5), 2);
  assert.equal(parseConcurrency(['--concurrency=3'], 5), 3);
  for (const bad of [['--concurrency'], ['--concurrency', '0'], ['--concurrency', '-1'], ['--concurrency=abc'], ['--unknown']]) {
    assert.throws(() => parseConcurrency(bad, 5), JSON.stringify(bad));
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

test('runParallel enforces bounded concurrency and preserves task result order', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'run-parallel-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tasks = [1, 2, 3, 4, 5].map(n => ({
    label: `t${n}`,
    command: `node -e 'const fs = require("node:fs"); const p = "${dir}/active-${n}"; fs.writeFileSync(p, ""); const c = fs.readdirSync("${dir}").filter(f => f.startsWith("active-")).length; fs.appendFileSync("${dir}/peaks.log", c + "\\n"); fs.unlinkSync(p);'`,
  }));
  const res = await runParallel(tasks, { concurrency: 2 });
  assert.equal(res.failed, 0);
  assert.deepEqual(res.results.map(r => r.label), ['t1', 't2', 't3', 't4', 't5']);
  const peaks = readFileSync(join(dir, 'peaks.log'), 'utf8').trim().split('\n').map(Number);
  assert.equal(peaks.length, 5);
  assert.ok(Math.max(...peaks) <= 2, `expected max active <= 2, got ${Math.max(...peaks)}`);
});

test('CLI exits 0 when all tasks succeed and 1 when any task fails', () => {
  const good = spawnSync(process.execPath, [script, '--concurrency', '2'], { input: 'A :: echo a\nB :: echo b\nC :: echo c\n', encoding: 'utf8' });
  assert.equal(good.status, 0);
  const bad = spawnSync(process.execPath, [script, '--concurrency', '2'], { input: 'A :: echo a\nB :: exit 1\n', encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /1 parallel task\(s\) failed/);
});
