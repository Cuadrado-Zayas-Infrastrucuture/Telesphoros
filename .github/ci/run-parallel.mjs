// Runs independent verify commands concurrently on the same runner, failing closed if any task exits non-zero or is signalled.
// Input on stdin: one `label :: command` per non-empty, non-comment line.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function parseTasks(text) {
  const tasks = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const sep = line.indexOf('::');
    if (sep <= 0) throw new Error(`Invalid parallel task line: ${line}`);
    const label = line.slice(0, sep).trim();
    const command = line.slice(sep + 2).trim();
    if (!label || !command) throw new Error(`Invalid parallel task line: ${line}`);
    tasks.push({ label, command });
  }
  if (tasks.length === 0) throw new Error('No parallel tasks provided.');
  return tasks;
}

export function parseConcurrency(argv, fallback) {
  let concurrency = fallback;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--concurrency') {
      const raw = argv[++i];
      if (!/^[1-9]\d*$/.test(raw ?? '')) throw new Error(`Invalid --concurrency value: ${raw ?? '(missing)'}`);
      concurrency = Number(raw);
    } else if (arg.startsWith('--concurrency=')) {
      const raw = arg.slice('--concurrency='.length);
      if (!/^[1-9]\d*$/.test(raw)) throw new Error(`Invalid --concurrency value: ${raw}`);
      concurrency = Number(raw);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return concurrency;
}

function runOne({ label, command }, { cwd, env }) {
  return new Promise((resolveTask) => {
    const started = Date.now();
    const child = spawn('bash', ['-e', '-o', 'pipefail', '-c', command], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    child.stdout.on('data', b => chunks.push(b));
    child.stderr.on('data', b => chunks.push(b));
    child.on('error', err => {
      resolveTask({ label, code: 1, signal: null, durationMs: Date.now() - started, output: String(err?.message ?? err) + '\n' });
    });
    child.on('close', (code, signal) => {
      resolveTask({ label, code: code ?? 1, signal, durationMs: Date.now() - started, output: Buffer.concat(chunks).toString('utf8') });
    });
  });
}

export async function runParallel(tasks, { env = process.env, cwd = process.cwd(), concurrency = tasks.length } = {}) {
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('No parallel tasks provided.');
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error(`Invalid concurrency: ${concurrency}`);
  const results = new Array(tasks.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await runOne(tasks[index], { cwd, env });
    }
  });
  await Promise.all(workers);
  let failed = 0;
  for (const r of results) {
    const ok = r.code === 0 && !r.signal;
    if (!ok) failed++;
    const status = ok ? 'PASS' : `FAIL (exit=${r.code}${r.signal ? `, signal=${r.signal}` : ''})`;
    process.stdout.write(`::group::${r.label} — ${status} (${(r.durationMs / 1000).toFixed(1)}s)\n`);
    if (r.output) process.stdout.write(r.output.endsWith('\n') ? r.output : r.output + '\n');
    process.stdout.write('::endgroup::\n');
  }
  return { results, failed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const tasks = parseTasks(readFileSync(0, 'utf8'));
  const concurrency = parseConcurrency(process.argv.slice(2), tasks.length);
  const { failed } = await runParallel(tasks, { concurrency });
  if (failed > 0) {
    process.stderr.write(`${failed} parallel task(s) failed.\n`);
    process.exitCode = 1;
  }
}
