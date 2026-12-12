// Decides how much of ci.yml a run must do, from the changed files paths-filter lists and the reuse
// steps that ran before this one. The `changes` job runs this last; every other job reads its outputs and nothing else:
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
// The changed files come from dorny/paths-filter, not from git: on a pull request the action lists them through the
// REST API, on a push to main it diffs against the previous commit. paths-filter outputs are ANY-quantified ("at least
// one changed file matches"), so the terraform and postgres decisions read its `terraform` / `postgres` filter outputs
// directly; the docs-only, image and services decisions are ALL-quantified ("every changed file matches") and need the
// full list, which the `all` filter supplies as JSON for classify() below. Enumerating a complement filter for those
// would fail open when a new directory or package appears, so they stay here as pure predicates.
// Tree reuse and the nightly dedup live in merge-reuse.mjs and nightly-reuse.mjs; those steps run before this one and
// hand it a single `reuse` flag. This file never reads git and never calls the API.
//
// The base-branch protection the old scope.mjs had ("a pull request runs the base branch's copy of the decision code")
// is gone with it: the filter config now lives in ci.yml, which the pull request itself supplies. The residual control
// is human review of changes under .github/, which docs/ops/ci-cd.md ("Who decides the scope") already names.
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The required checks in .github/rulesets/main.json. guard tests pin this list to the ruleset. */
export const requiredChecks = ['verify', 'database-and-storage', 'browser', 'terraform', 'terraform-lint', 'secret-scan', 'image'];
/** The required checks that no infrastructure change skips (see the exception to tree-reuse condition B in merge-reuse.mjs). */
export const terraformChecks = ['terraform', 'terraform-lint'];

const everything = (reason) => ({ heavy: true, guards: true, terraform: true, postgres: true, archive: true, services: true, reason });
const reused = (archive, reason) => ({ heavy: false, guards: false, terraform: false, postgres: false, archive, services: false, reason });
const documentation = (archive, reason) => ({ heavy: false, guards: true, terraform: false, postgres: false, archive, services: false, reason });

/**
 * A path whose change cannot alter what the heavy jobs prove. Deliberately narrow. Markdown elsewhere is read by tests
 * (knowledge/lab-report-reader/v2-handoff/ORIGIN.md by handoff-import.spec.ts), and docs/ holds JSON and PNG files that are not documentation.
 * The only code that reads documentation is test:infra (docs/ops/break-glass.md, docs/ops/staging-plan-review.md, docs/ops/staging-expected.json),
 * test:ci-config (docs/status/, CLAUDE.md, docs/ops/environments.md with docs/ops/staging-expected.json) and check:workflows
 * (docs/engineering/workflows.md); scope-classify.test.mjs lists the readers, so a new one turns the guard red.
 */
export const docsPath = (p) => /^docs\/(?:[^/\0]+\/)*[^/\0]+\.md$/.test(p) || /^[^/\0]+\.md$/.test(p) || p === 'docs/ops/staging-expected.json';
/** Paths the terraform and terraform-lint jobs can depend on (the roots, the lambda source, the lint config, the workflow itself). */
export const terraformPath = (p) => p.startsWith('infrastructure/') || p === '.tflint.hcl' || p.startsWith('.github/');

/**
 * A path that cannot change the API image or its rehearsal. The image builds only the backend and the worker and the four workspace packages they
 * import (shared-types, cpic-schema, fake-idp, jobs; infrastructure/docker/api.Dockerfile), so these areas are outside it; anything else,
 * including .github/, the lockfile, the root package files and docs/ files that are not markdown, runs the image job.
 */
export const outsideImagePath = (p) =>
  docsPath(p) ||
  /^(?:apps\/(?:frontend|ai-service)|packages\/(?:smart-pilot|fhir-utils)|infrastructure\/(?:terraform|terraform-state|lambda|k8s|monitoring)|sidecars|ml|specs|\.claude|\.agents)\//.test(
    p,
  );

/**
 * A path that cannot affect the backend or worker service suites (apps/frontend, specs, and docsPath). Frontend PRs still run full verify and
 * browser checks, and merge_group / nightly runs always execute all service profiles.
 */
export const outsideServicePath = (p) => docsPath(p) || /^(?:apps\/frontend|specs)\//.test(p);

/**
 * Inputs of the steps that only service-postgres runs: the reader-engine re-measure (check-without-reader.sh and its list), the demo seed
 * (scripts/local-review/, through the compiled migrator), and the fixture-lifecycle regressions (scripts/test-fixtures/ and the backend test
 * helpers they drive). A change to one of them used to go red only in the next nightly (audit 2026-11-19).
 */
export const postgresPath = (p) =>
  p.startsWith('scripts/test-fixtures/') ||
  p.startsWith('scripts/local-review/') ||
  p === 'scripts/check-without-reader.sh' ||
  p.startsWith('apps/backend/migrations/') ||
  /^apps\/backend\/test\/helpers\/(?:reader-engine|fixture-|spec-deadline\.)/.test(p);

/** { docsOnly, terraform, postgres, image, services } for a list of changed paths, or null when the list cannot be trusted (empty, or not strings). */
export function classify(files) {
  if (!Array.isArray(files) || files.length === 0 || files.some((f) => typeof f !== 'string' || f === '' || f.startsWith('/') || f.split('/').includes('..'))) return null;
  return {
    docsOnly: files.every(docsPath),
    terraform: files.some(terraformPath),
    postgres: files.some(postgresPath),
    image: !files.every(outsideImagePath),
    services: !files.every(outsideServicePath),
  };
}

/**
 * The scope of this run, from the environment the `changes` job sets:
 *   REUSE          'true' when nightly-reuse.mjs or merge-reuse.mjs already proved this commit, else '' or 'false'
 *   CHANGED_FILES  the paths-filter `all_files` output (a JSON array of paths), else '' when the filter step was skipped
 *   TERRAFORM      the paths-filter `terraform` output ('true' / 'false' / ''), else '' when the filter step was skipped
 *   POSTGRES       the paths-filter `postgres` output, as above
 *   RELEASE_ENABLED 'true' when a release is armed (a push only; a pull request never arms one)
 * Returns { heavy, guards, terraform, postgres, archive, services, reason } and never throws: an error is a reason to run everything.
 * The terraform / postgres filter outputs are the decision where they exist; where a filter output is missing (the filter step was
 * skipped or a filter was removed from ci.yml) the pure predicates above decide instead, so a missing filter cannot skip work.
 */
export function decide(env) {
  try {
    const event = env.GITHUB_EVENT_NAME;
    const releaseArmed = env.RELEASE_ENABLED === 'true' && event === 'push';
    if (env.REUSE === 'true') {
      return reused(
        releaseArmed,
        'an earlier run already proved this commit; this run still runs secret-scan' + (releaseArmed ? ' and the image job while a release is armed' : ''),
      );
    }
    if (event !== 'pull_request' && event !== 'push') {
      return everything('a merge_group, nightly or manual run is the complete run unless an earlier run proved it');
    }
    let files = null;
    try {
      files = JSON.parse(env.CHANGED_FILES ?? '');
    } catch {
      files = null;
    }
    const kind = classify(files);
    if (!kind) return everything('the changed files cannot be read with certainty');
    const terraform = env.TERRAFORM === 'true' || (env.TERRAFORM !== 'false' && kind.terraform);
    const postgres = env.POSTGRES === 'true' || (env.POSTGRES !== 'false' && kind.postgres);
    if (kind.docsOnly)
      return documentation(
        releaseArmed,
        `only documentation changed (${files.length} file${files.length === 1 ? '' : 's'}: docs/**/*.md, root *.md, or docs/ops/staging-expected.json)`,
      );
    const area = terraform
      ? 'infrastructure, the lint configuration or the workflow changed'
      : 'nothing under infrastructure/, .tflint.hcl or .github/ changed, so the terraform jobs are skipped';
    const image = kind.image || releaseArmed ? '' : '; every changed path is outside the image, so the image job is skipped';
    const services = kind.services ? '' : '; every changed path is outside the backend/worker service surface, so the service jobs are skipped';
    const postgresNote = postgres ? 'an input of the standalone PostgreSQL profile changed, so it runs' : 'the standalone PostgreSQL profile is left to the nightly';
    return {
      ...everything(`${files.length} files changed; ${area}; ${postgresNote}${image}${services}`),
      terraform,
      postgres,
      archive: kind.image || releaseArmed,
      services: kind.services,
    };
  } catch (error) {
    return everything(`could not prove a smaller scope (${error?.message ?? 'error'})`);
  }
}

/** Entry point for the workflow: write the six outputs and a one-line summary. */
export function main(env = process.env) {
  const result = decide(env);
  const lines = ['heavy', 'guards', 'terraform', 'postgres', 'archive', 'services'].map((key) => `${key}=${result[key]}`);
  // No output file means the jobs below would read empty strings and skip: fail the step instead, so `changes` fails and they all run.
  if (!env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is not set');
  appendFileSync(env.GITHUB_OUTPUT, lines.join('\n') + '\n');
  const summary = `Scope: ${lines.join(', ')}. ${result.reason}.`;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary + '\n');
  process.stdout.write(summary + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
