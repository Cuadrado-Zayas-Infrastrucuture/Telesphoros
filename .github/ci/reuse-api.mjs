// Shared by the two reuse checks (nightly-reuse.mjs, merge-reuse.mjs): the required checks, the strict
// "every required check is a completed, successful job" shape, and the fixed-host GitHub REST read.
// Neither script re-implements these; a change to what counts as proof changes it once, here.
import { appendFileSync } from 'node:fs';

/** The required checks in .github/rulesets/main.json. guard tests pin this list to the ruleset. */
export const requiredChecks = ['verify', 'database-and-storage', 'browser', 'terraform', 'terraform-lint', 'secret-scan', 'image'];

/**
 * True when every required check is a completed, successful job of the run (a skipped or missing one is not). The names in `skippable` may
 * instead be skipped, but must still be there and completed: a missing, failed or cancelled one never passes.
 */
export function allRequiredPassed(jobs, names = requiredChecks, skippable = []) {
  if (!Array.isArray(jobs)) return false;
  return names.every((name) => {
    const same = jobs.filter((j) => j?.name === name);
    const ok = skippable.includes(name) ? ['success', 'skipped'] : ['success'];
    return same.length > 0 && same.every((j) => j.status === 'completed' && ok.includes(j.conclusion));
  });
}

/** The newest completed, successful run of ci.yml in this repository for `event` at `head`, whose latest attempt shows every `required` job as success. */
export async function findVerifiedRun(api, repository, { event, head, required, skippable = [] }) {
  const listed = await api(`/repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${head}&event=${event}&per_page=30`);
  const candidates = (listed?.workflow_runs ?? [])
    .filter(
      (r) =>
        r?.head_sha === head &&
        r.event === event &&
        r.status === 'completed' &&
        r.conclusion === 'success' &&
        r.head_repository?.full_name === repository &&
        r.repository?.full_name === repository &&
        Number.isSafeInteger(r.id),
    )
    .slice(0, 10);
  for (const run of candidates) {
    const jobs = await api(`/repos/${repository}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (allRequiredPassed(jobs?.jobs, required, skippable)) return run;
  }
  return null;
}

/** GitHub REST read, same shape as the budget request in service-deadline.mjs: fixed host, no redirects, bounded wait. */
export function githubApi(env, request = fetch) {
  return async (path) => {
    if (!env.GH_TOKEN || env.GITHUB_API_URL !== 'https://api.github.com') throw new Error('API access is not configured');
    const response = await request(env.GITHUB_API_URL + path, {
      headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`API answered ${response.status}`);
    return response.json();
  };
}

const sha40 = /^[a-f0-9]{40}$/;
const repoName = /^[\w.-]+\/[\w.-]+$/;

/** The run identity a reuse proof needs, or null with the reason it cannot be read. */
export function runIdentity(env) {
  const { GITHUB_SHA: sha, GITHUB_REPOSITORY: repository } = env;
  if (!sha40.test(sha ?? '') || !repoName.test(repository ?? '')) return { identity: null, reason: 'run identity is unreadable' };
  return { identity: { sha, repository }, reason: '' };
}

/**
 * Entry point shared by the reuse scripts: `prove` returns the verifying run or null; the step writes one output,
 * `reuse=true` or `reuse=false`, and never fails the step on a refusal — a run that cannot prove reuse runs everything.
 * Only a missing GITHUB_OUTPUT fails, so `changes` fails and every job runs.
 */
export async function mainReuse(env = process.env, prove) {
  let run = null;
  let reason = '';
  try {
    ({ run, reason } = await prove(env));
  } catch (error) {
    run = null;
    reason = `could not prove reuse (${error?.message ?? 'error'})`;
  }
  if (!env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is not set');
  appendFileSync(env.GITHUB_OUTPUT, `reuse=${run ? 'true' : 'false'}\n`);
  const summary = run ? `Reuse: run ${run.id} already proved this commit; nothing to repeat.` : `Reuse: no. ${reason}.`;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
  process.stdout.write(summary + '\n');
  return { run, reason };
}
