// Decides how much of ci.yml a run must do, so a run never repeats work that an earlier run already proved.
// The `changes` job runs this first; every other job reads its outputs and nothing else:
//   heavy     'true'  browser runs and verify runs all of its steps (the service jobs also require `services` not to be 'false')
//   guards    'true'  verify runs at all; with heavy 'false' it runs only the three guards that read documentation (test:infra, test:ci-config, check:workflows)
//   terraform 'true'  terraform and terraform-lint run
//   postgres  'true'  the standalone PostgreSQL profile (service-postgres) runs, and the joining gate expects all three backend profiles; 'false' expects
//                     memory and PostgreSQL + S3 only (service-profiles.mjs reads this output, only an explicit success of `changes` with 'false' narrows it)
//   archive   'true'  the image job builds the OCI archive (it also feeds release-image, so it is kept whenever a release is armed); 'false' when
//                     every changed path is outside the image (outsideImagePath)
//   services  'true'  the isolated backend/worker service jobs (service-memory, service-postgres-s3, service-worker) and database-and-storage run;
//                     'false' when every changed path is outside the service surface (outsideServicePath: frontend, specs, docs)
// Every doubt resolves to 'true'. A run that cannot prove it may skip, does everything.
//
// Reasons a run may do less, in this order:
//   1. tree reuse after a merge (below): the same commit passed a merge_group run, or the same tree passed all required checks on a pull_request;
//   2. documentation only: every changed file is docs/**/*.md, a *.md in the repository root, or docs/ops/staging-expected.json (see docsPath);
//   3. no infrastructure change: terraform and terraform-lint are skipped when nothing under infrastructure/, .tflint.hcl or .github/ changed;
//   4. the standalone PostgreSQL profile runs in the nightly (event schedule), in a manual run (workflow_dispatch), in any run that could not be
//      narrowed, and in a pull request or push that changes one of its own inputs (postgresPath). A nightly is itself skipped when an earlier nightly
//      already passed everything, service-postgres included, at the same commit of main.
//   5. nothing the image is built from changed: the image job is skipped when every changed path is outside it (outsideImagePath), unless a release
//      is armed on a push.
//   6. nothing the backend or worker tests depend on changed: the service path is skipped when every changed path is outside it (outsideServicePath);
//      merge_group batches and the nightly always run everything.
//
// Tree reuse (post-merge push to main). Either:
//   A. A completed, successful merge_group run of THIS workflow on this repository verified exact head_sha M with all required checks succeeding; OR
//   B. The ruleset requires a pull request to be up to date with main before it merges, so the merged head P contains main's previous tip B, and
//      the merge commit M that lands on main has exactly P's tree. The pull-request run tested the merge of P with the main of that moment, which
//      is also P's tree (that main is an ancestor of B, hence of P). M is therefore the same files that run already verified. The push run is
//      allowed to skip only when ALL of this holds, each proved here and not assumed:
//   1. the event is a push to refs/heads/main;
//   2. M is a two-parent merge commit (parents B and P); a squash or rebase merge has no recorded head, so reuse is refused (the later rules may still apply);
//   3. tree(M) equals tree(P) and P contains B (git merge-base --is-ancestor B P);
//   4. a completed run of THIS workflow on this repository (not a fork) exists for event pull_request with head_sha P and conclusion success;
//   5. that run's latest attempt shows each required check as a job that completed with conclusion success. A skipped job does not count:
//      a draft or documentation-only run reports every check as skipped, and a skipped check proves nothing about code.
//      Exceptions: when what the merge brings in (B..M) would skip terraform/terraform-lint (rule 3), image (rule 5), or database-and-storage (rule 6)
//      on this push too, those checks may be success OR skipped; they must still be present and completed, and every other required check must be success.
//      A diff that cannot be read keeps the strict rule.
// docs/ops/ci-cd.md ("Skipping work: what is proved") states the same list for people.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The required checks in .github/rulesets/main.json. guard tests pin this list to the ruleset. */
export const requiredChecks = ['verify', 'database-and-storage', 'browser', 'terraform', 'terraform-lint', 'secret-scan', 'image'];
/** The required checks that rule 3 skips when no infrastructure path changed (see the exception to reuse condition 5). */
export const terraformChecks = ['terraform', 'terraform-lint'];

const sha40 = /^[a-f0-9]{40}$/;
const everything = reason => ({ heavy: true, guards: true, terraform: true, postgres: true, archive: true, services: true, reason });
const reused = (archive, reason) => ({ heavy: false, guards: false, terraform: false, postgres: false, archive, services: false, reason });
const documentation = (archive, reason) => ({ heavy: false, guards: true, terraform: false, postgres: false, archive, services: false, reason });

/**
 * A path whose change cannot alter what the heavy jobs prove. Deliberately narrow. Markdown elsewhere is read by tests
 * (knowledge/lab-report-reader/v2-handoff/ORIGIN.md by handoff-import.spec.ts), and docs/ holds JSON and PNG files that are not documentation.
 * The only code that reads documentation is test:infra (docs/ops/break-glass.md, docs/ops/staging-plan-review.md, docs/ops/staging-expected.json),
 * test:ci-config (docs/status/, CLAUDE.md, docs/ops/environments.md with docs/ops/staging-expected.json) and check:workflows
 * (docs/engineering/workflows.md); scope.test.mjs lists the readers, so a new one turns the guard red.
 */
export const docsPath = p =>
  /^docs\/(?:[^/\0]+\/)*[^/\0]+\.md$/.test(p) || /^[^/\0]+\.md$/.test(p) || p === 'docs/ops/staging-expected.json';
/** Paths the terraform and terraform-lint jobs can depend on (the roots, the lambda source, the lint config, the workflow itself). */
export const terraformPath = p => p.startsWith('infrastructure/') || p === '.tflint.hcl' || p.startsWith('.github/');

/**
 * A path that cannot change the API image or its rehearsal. The image builds only the backend and the worker and the four workspace packages they
 * import (shared-types, cpic-schema, fake-idp, jobs; infrastructure/docker/api.Dockerfile), so these areas are outside it; anything else,
 * including .github/, the lockfile, the root package files and docs/ files that are not markdown, runs the image job.
 */
export const outsideImagePath = p =>
  docsPath(p) || /^(?:apps\/(?:frontend|ai-service)|packages\/fhir-utils|tests\/smart-pilot|infrastructure\/(?:terraform|terraform-state|lambda|k8s|monitoring)|sidecars|ml|specs|\.claude|\.agents)\//.test(p);

/**
 * A path that cannot affect the backend or worker service suites (apps/frontend, specs, and docsPath). Frontend PRs still run full verify and
 * browser checks, and merge_group / nightly runs always execute all service profiles.
 */
export const outsideServicePath = p => docsPath(p) || /^(?:apps\/frontend|specs)\//.test(p);

/**
 * Inputs of the steps that only service-postgres runs: the reader-engine re-measure (check-without-reader.sh and its list), the demo seed
 * (scripts/local-review/, through the compiled migrator), and the fixture-lifecycle regressions (scripts/test-fixtures/ and the backend test
 * helpers they drive). A change to one of them used to go red only in the next nightly (audit 2026-11-19).
 */
export const postgresPath = p =>
  p.startsWith('scripts/test-fixtures/') || p.startsWith('scripts/local-review/') || p === 'scripts/check-without-reader.sh' || p.startsWith('apps/backend/migrations/') ||
  /^apps\/backend\/test\/helpers\/(?:reader-engine|fixture-|spec-deadline\.)/.test(p);

/** { docsOnly, terraform, postgres, image, services } for a list of changed paths, or null when the list cannot be trusted (empty, or not strings). */
export function classify(files) {
  if (!Array.isArray(files) || files.length === 0 || files.some(f => typeof f !== 'string' || f === '' || f.startsWith('/') || f.split('/').includes('..'))) return null;
  return {
    docsOnly: files.every(docsPath),
    terraform: files.some(terraformPath),
    postgres: files.some(postgresPath),
    image: !files.every(outsideImagePath),
    services: !files.every(outsideServicePath),
  };
}

/** The paths this run changes, or null when they cannot be read with certainty (the caller then runs everything). */
export function changedFiles(env, git) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_SHA: sha } = env;
  let from;
  if (event === 'pull_request') {
    // The checkout is GitHub's test merge of the head into the base. If it could not be built the checkout is the head itself, whose parent is
    // not the base, so the shape is checked: two parents, the second being the head the event names.
    const parents = parentsOf(git, sha);
    if (parents.length !== 2 || !sha40.test(env.PR_HEAD_SHA ?? '') || parents[1] !== env.PR_HEAD_SHA) return null;
    from = parents[0];
  } else if (event === 'push' && ref === 'refs/heads/main') {
    from = env.BEFORE_SHA;
    if (!sha40.test(from ?? '') || /^0+$/.test(from)) return null;
    git(['cat-file', '-e', `${from}^{commit}`]);
  } else return null;
  const names = git(['diff', '--name-only', '-z', '--no-renames', from, sha]).split('\0').filter(Boolean);
  return names.length ? names : null;
}

/** { sha, parents } of a commit, from `git rev-list --parents -n1`. */
export function parentsOf(git, sha) {
  const [self, ...parents] = git(['rev-list', '--parents', '-n1', sha]).trim().split(' ');
  if (self !== sha || ![self, ...parents].every(s => sha40.test(s))) throw new Error('unreadable commit');
  return parents;
}

/**
 * True when every required check is a completed, successful job of the run (a skipped or missing one is not). The names in `skippable` may
 * instead be skipped, but must still be there and completed: a missing, failed or cancelled one never passes.
 */
export function allRequiredPassed(jobs, names = requiredChecks, skippable = []) {
  if (!Array.isArray(jobs)) return false;
  return names.every(name => {
    const same = jobs.filter(j => j?.name === name);
    const ok = skippable.includes(name) ? ['success', 'skipped'] : ['success'];
    return same.length > 0 && same.every(j => j.status === 'completed' && ok.includes(j.conclusion));
  });
}

/** Proof for tree reuse (conditions A or B in the header). Returns the reuse result, or { reason } naming the first proof that is missing. */
async function proveReuse(env, { git, api }) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_SHA: sha, GITHUB_REPOSITORY: repository } = env;
  if (event !== 'push' || ref !== 'refs/heads/main') return { reason: `${event} on ${ref} is not a push to main` };
  if (!sha40.test(sha ?? '') || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) return { reason: 'run identity is unreadable' };
  const mgRun = await findVerifiedRun(api, repository, { event: 'merge_group', head: sha, required: requiredChecks, skippable: [] });
  if (mgRun) return reused(env.RELEASE_ENABLED === 'true', `commit ${sha} was verified by merge-queue run ${mgRun.id}; all ${requiredChecks.length} required checks succeeded there`);
  const parents = parentsOf(git, sha);
  if (parents.length !== 2) return { reason: `${parents.length} parents: only a two-parent merge commit records the pull-request head` };
  const [base, head] = parents;
  const tree = git(['rev-parse', `${sha}^{tree}`]).trim();
  if (!sha40.test(tree) || git(['rev-parse', `${head}^{tree}`]).trim() !== tree) return { reason: 'the merge commit tree differs from the pull-request head tree' };
  try { git(['merge-base', '--is-ancestor', base, head]); } catch { return { reason: 'the pull-request head does not contain the previous main tip' }; }
  const brought = classify(git(['diff', '--name-only', '-z', '--no-renames', base, sha]).split('\0').filter(Boolean));
  const skippable = [
    ...(brought && !brought.terraform ? terraformChecks : []),
    ...(brought && !brought.image ? ['image'] : []),
    ...(brought && !brought.services ? ['database-and-storage'] : []),
  ];
  const run = await findVerifiedRun(api, repository, { event: 'pull_request', head, required: requiredChecks, skippable });
  const which = skippable.length
    ? `the other ${requiredChecks.length - skippable.length} required checks succeeded there, and ${skippable.join(', ')} succeeded or were skipped as this push would skip them`
    : `all ${requiredChecks.length} required checks succeeded there`;
  if (run) return reused(env.RELEASE_ENABLED === 'true', `tree ${tree} was verified by pull-request run ${run.id} at head ${head}; ${which}`);
  return { reason: `no successful pull-request run with all required checks found for head ${head}` };
}

/** The newest completed, successful run of ci.yml in this repository for `event` at `head`, whose latest attempt shows every `required` job as success. */
async function findVerifiedRun(api, repository, { event, head, required, skippable = [] }) {
  const listed = await api(`/repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${head}&event=${event}&per_page=30`);
  const candidates = (listed?.workflow_runs ?? [])
    .filter(r => r?.head_sha === head && r.event === event && r.status === 'completed' && r.conclusion === 'success'
      && r.head_repository?.full_name === repository && r.repository?.full_name === repository && Number.isSafeInteger(r.id))
    .slice(0, 10);
  for (const run of candidates) {
    const jobs = await api(`/repos/${repository}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
    if (allRequiredPassed(jobs?.jobs, required, skippable)) return run;
  }
  return null;
}

/** The nightly does nothing when an earlier nightly already passed every required check and the standalone PostgreSQL profile at this commit of main. */
async function proveNightly(env, { api }) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_SHA: sha, GITHUB_REPOSITORY: repository } = env;
  if (event !== 'schedule' || ref !== 'refs/heads/main') return { reason: `${event} on ${ref} is not the nightly` };
  if (!sha40.test(sha ?? '') || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) return { reason: 'run identity is unreadable' };
  const run = await findVerifiedRun(api, repository, { event: 'schedule', head: sha, required: [...requiredChecks, 'service-postgres'] });
  if (run) return { heavy: false, guards: false, terraform: false, postgres: false, archive: false, services: false, reason: `main at ${sha} already passed the full nightly run ${run.id}; nothing to repeat` };
  return { reason: `no earlier nightly passed every check and the PostgreSQL profile at ${sha}` };
}

/**
 * The scope of this run. `api(path)` returns parsed JSON or throws; `git(args)` returns stdout or throws.
 * Returns { heavy, guards, terraform, postgres, archive, services, reason } and never throws: an error is a reason to run everything.
 */
export async function decide(env, deps) {
  try {
    if (env.GITHUB_EVENT_NAME === 'schedule') {
      const nightly = await proveNightly(env, deps);
      return nightly.heavy !== undefined ? nightly : everything(`nightly: ${nightly.reason}`);
    }
    const proof = await proveReuse(env, deps);
    if (proof.heavy !== undefined) return proof;
    const files = changedFiles(env, deps.git);
    const kind = classify(files);
    if (!kind) return everything(`${proof.reason}; the changed files cannot be read with certainty`);
    const releaseArmed = env.RELEASE_ENABLED === 'true' && env.GITHUB_EVENT_NAME === 'push';
    if (kind.docsOnly) return documentation(releaseArmed, `only documentation changed (${files.length} file${files.length === 1 ? '' : 's'}: docs/**/*.md, root *.md, or docs/ops/staging-expected.json); ${proof.reason}`);
    const area = kind.terraform ? 'infrastructure, the lint configuration or the workflow changed' : 'nothing under infrastructure/, .tflint.hcl or .github/ changed, so the terraform jobs are skipped';
    const image = kind.image || releaseArmed ? '' : '; every changed path is outside the image, so the image job is skipped';
    const services = kind.services ? '' : '; every changed path is outside the backend/worker service surface, so the service jobs are skipped';
    const postgres = kind.postgres ? 'an input of the standalone PostgreSQL profile changed, so it runs' : 'the standalone PostgreSQL profile is left to the nightly';
    return {
      ...everything(`${files.length} files changed; ${area}; ${postgres}${image}${services}; ${proof.reason}`),
      terraform: kind.terraform,
      postgres: kind.postgres,
      archive: kind.image || releaseArmed,
      services: kind.services,
    };
  } catch (error) {
    return everything(`could not prove a smaller scope (${error?.message ?? 'error'})`);
  }
}

/** GitHub REST read, same shape as the budget request in service-deadline.mjs: fixed host, no redirects, bounded wait. */
export function githubApi(env, request = fetch) {
  return async path => {
    if (!env.GH_TOKEN || env.GITHUB_API_URL !== 'https://api.github.com') throw new Error('API access is not configured');
    const response = await request(env.GITHUB_API_URL + path, {
      headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' },
      redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`API answered ${response.status}`);
    return response.json();
  };
}

const gitCommand = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Entry point for the workflow: write the six outputs and a one-line summary. */
export async function main(env = process.env, deps = { git: gitCommand, api: githubApi(env) }) {
  const result = await decide(env, deps);
  const lines = ['heavy', 'guards', 'terraform', 'postgres', 'archive', 'services'].map(key => `${key}=${result[key]}`);
  // No output file means the jobs below would read empty strings and skip: fail the step instead, so `changes` fails and they all run.
  if (!env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is not set');
  appendFileSync(env.GITHUB_OUTPUT, lines.join('\n') + '\n');
  const summary = `Scope: ${lines.join(', ')}. ${result.reason}.`;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
  process.stdout.write(summary + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
