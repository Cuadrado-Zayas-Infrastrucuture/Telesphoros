// Run with: node --test .github/ci/scope-classify.test.mjs   (part of pnpm test:ci-config)
// Controls for the run-scope decision (.github/ci/scope-classify.mjs) and for how ci.yml uses it. A skip is only safe if the proof behind it is
// real, so every structural rule has a mutation that must turn it red. The changed files come from dorny/paths-filter (see scope-classify.mjs);
// the reuse proofs live in nightly-reuse.mjs and merge-reuse.mjs and are tested in reuse.test.mjs.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { classify, decide, docsPath, main, outsideImagePath, outsideServicePath, postgresPath, requiredChecks } from './scope-classify.mjs';
import {
  archiveCondition,
  gateCondition,
  guardsCondition,
  heavyCondition,
  heavyStepCondition,
  jobOf,
  postgresCondition,
  servicesCondition,
  terraformCondition,
} from './service-layout.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const workflow = read('../workflows/ci.yml');
const ruleset = JSON.parse(read('../rulesets/main.json'));

// ---- the path predicates and the classifier (pure; no git, no API) ----

test('docsPath accepts only markdown under docs/, in the repository root, and docs/ops/staging-expected.json', () => {
  for (const ok of [
    'docs/STATUS.md',
    'docs/ops/ci-cd.md',
    'docs/ops/staging-expected.json',
    'docs/design/previews/notes.md',
    'docs/old.md',
    'docs/ops/new-note.md',
    'README.md',
    'CLAUDE.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
  ])
    assert.equal(docsPath(ok), true, ok);
  for (const no of [
    'docs/clinical-validation/report-lookup-offline-v1-results.json',
    'docs/design/previews/landing-mobile-375.png',
    'docs/.gitkeep',
    'docs/x.MD',
    'docs/x.md.bak',
    'docs/',
    'docs',
    'docs.md/x.ts',
    'xdocs/a.md',
    'apps/backend/README.md',
    'knowledge/lab-report-reader/v2-handoff/ORIGIN.md',
    '.github/pull_request_template.md',
    '.claude/skills/speckit-plan/SKILL.md',
    'specs/002-signed-image-release/spec.md',
    'packages/smart-pilot/test/fhir-ig/README.md',
    'docs/a\0b.md',
    'a.md\0.ts',
  ])
    assert.equal(docsPath(no), false, no);
});

test('outsideServicePath skips backend/worker service tests only for frontend, specs, and docsPath', () => {
  for (const ok of ['apps/frontend/src/a.tsx', 'specs/056-therapeutic-class-matrix/spec.md', 'docs/ops/ci-cd.md', 'docs/ops/staging-expected.json', 'README.md']) {
    assert.equal(outsideServicePath(ok), true, ok);
  }
  for (const no of [
    'apps/backend/src/a.ts',
    'apps/worker/src/a.ts',
    'apps/ai-service/src/a.ts',
    'packages/shared-types/src/a.ts',
    'packages/fhir-utils/src/a.ts',
    'infrastructure/terraform/api.tf',
    'pnpm-lock.yaml',
    'package.json',
    '.github/workflows/ci.yml',
    'apps/frontendx/a.ts',
  ]) {
    assert.equal(outsideServicePath(no), false, no);
  }
});

test('the image job is skipped only when every changed path is outside the image; a release, the lockfile or the workflow keeps it', () => {
  for (const p of [
    'apps/frontend/src/a.tsx',
    'apps/ai-service/src/a.ts',
    'packages/smart-pilot/src/a.ts',
    'infrastructure/terraform/api.tf',
    'infrastructure/lambda/x/index.js',
    'specs/001-tenant-capability/spec.md',
    '.claude/skills/speckit-analyze/SKILL.md',
    'docs/ops/ci-cd.md',
    'README.md',
  ])
    assert.equal(outsideImagePath(p), true, p);
  for (const p of [
    'apps/backend/src/a.ts',
    'apps/worker/src/a.ts',
    'packages/shared-types/src/a.ts',
    'packages/jobs/src/a.ts',
    'packages/cpic-schema/a.json',
    'packages/fake-idp/src/a.ts',
    'infrastructure/docker/api.Dockerfile',
    'pnpm-lock.yaml',
    'package.json',
    'pnpm-workspace.yaml',
    '.dockerignore',
    '.github/workflows/ci.yml',
    'docs/clinical-validation/r.json',
    'data/fixtures/knowledge/synthetic-structured/a.json',
    'apps/frontendx/a.ts',
    'knowledge/cpic/a.json',
  ])
    assert.equal(outsideImagePath(p), false, p);
});

test('every harness path that can change what the evaluation gate measures runs the whole verify job (FR-013)', () => {
  // The evaluation gate is a test in apps/ai-service, run by `pnpm test` inside verify. verify runs in full unless EVERY changed file is documentation,
  // so the model ID, SDK version, decoding settings, templates, lexicons and cases must live in files that are never documentation (not .md, not under docs/).
  for (const path of [
    'apps/ai-service/src/model-clients/port.ts',
    'apps/ai-service/src/prompts/explain-v1.ts',
    'apps/ai-service/src/evaluators/lexicons.ts',
    'apps/ai-service/evals/golden/cases.ts',
    'apps/ai-service/evals/pinned.ts',
    'apps/ai-service/package.json',
    'pnpm-lock.yaml',
  ]) {
    assert.equal(docsPath(path), false, path);
    // image differs by path (ai-service is outside the image, the lockfile is not); the image test covers it.
    const { docsOnly, terraform, postgres } = classify([path]);
    assert.deepEqual({ docsOnly, terraform, postgres }, { docsOnly: false, terraform: false, postgres: false }, path);
  }
  // Control: the same change is skipped when it hides in a markdown file under docs/, which is why a model ID must never live there.
  assert.equal(docsPath('docs/config/model-id.md'), true);
  assert.equal(classify(['docs/config/model-id.md']).docsOnly, true);
});

test('classify refuses a list it cannot trust, and separates documentation, code and infrastructure', () => {
  for (const bad of [null, undefined, 'docs/a.md', [], [''], [7], ['/etc/passwd'], ['docs/../apps/a.md'], ['../outside.md']])
    assert.equal(classify(bad), null, JSON.stringify(bad));
  assert.deepEqual(classify(['docs/a.md', 'README.md']), { docsOnly: true, terraform: false, postgres: false, image: false, services: false });
  assert.deepEqual(classify(['docs/ops/staging-expected.json']), { docsOnly: true, terraform: false, postgres: false, image: false, services: false });
  assert.deepEqual(classify(['docs/a.md', 'apps/backend/src/a.ts']), { docsOnly: false, terraform: false, postgres: false, image: true, services: true });
  assert.deepEqual(classify(['docs/clinical-validation/r.json']), { docsOnly: false, terraform: false, postgres: false, image: true, services: true });
  assert.deepEqual(classify(['apps/frontend/src/a.tsx', 'infrastructure/terraform/api.tf']), { docsOnly: false, terraform: true, postgres: false, image: false, services: true });
  assert.deepEqual(classify(['apps/frontend/src/a.tsx']), { docsOnly: false, terraform: false, postgres: false, image: false, services: false });
  assert.deepEqual(classify(['apps/backend/migrations/0075_outbox_append_tenant_binding.up.sql']), {
    docsOnly: false,
    terraform: false,
    postgres: true,
    image: true,
    services: true,
  });
  for (const infra of ['infrastructure/docker/api.Dockerfile', 'infrastructure/lambda/x/index.js', '.tflint.hcl', '.github/workflows/ci.yml', '.github/ci/guard.test.mjs']) {
    assert.equal(classify([infra]).terraform, true, infra);
  }
  for (const app of ['apps/backend/src/a.ts', 'pnpm-lock.yaml', 'package.json', 'scripts/staging/run-task.mjs', 'knowledge/cpic/a.json'])
    assert.equal(classify([app]).terraform, false, app);
});

test('a change to an input of the standalone PostgreSQL profile runs it on the pull request; a neighbouring path does not', () => {
  for (const p of [
    'scripts/test-fixtures/lifecycle.test.cjs',
    'scripts/local-review/seed.cjs',
    'scripts/check-without-reader.sh',
    'apps/backend/migrations/0007_captures.up.sql',
    'apps/backend/test/helpers/reader-engine-specs.json',
    'apps/backend/test/helpers/fixture-cleanup.ts',
    'apps/backend/test/helpers/spec-deadline.ts',
  ])
    assert.equal(postgresPath(p), true, p);
  for (const p of [
    'apps/backend/src/a.ts',
    'apps/backend/test/helpers/app.ts',
    'apps/backend/migrations',
    'docs/scripts/test-fixtures/a.md',
    'xscripts/local-review/a.cjs',
    'scripts/workspace-build/workspace.cjs',
  ])
    assert.equal(postgresPath(p), false, p);
});

// ---- decide(): paths-filter outputs in, six outputs out ----

/** Env for a pull request whose changed files are `files`, with the filter outputs as paths-filter would report them. */
const prEnv = (files, { terraform = '', postgres = '', reuse = '', release = 'false' } = {}) => ({
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_REF: 'refs/pull/1/merge',
  CHANGED_FILES: JSON.stringify(files),
  TERRAFORM: terraform,
  POSTGRES: postgres,
  REUSE: reuse,
  RELEASE_ENABLED: release,
});
const scope = (r) => [r.heavy, r.guards, r.terraform, r.archive, r.services];

test('a pull request that changes only documentation runs only the docs guards; any other file brings the whole run back', () => {
  const result = decide(prEnv(['docs/ops/new-note.md', 'README.md'], { terraform: 'false', postgres: 'false' }));
  assert.deepEqual(scope(result), [false, true, false, false, false], result.reason);
  assert.match(result.reason, /only documentation changed \(2 files/);
  // Each case carries the filter outputs paths-filter would report for its files: the terraform / postgres
  // decisions read the filters, so a workflow or infrastructure change must arrive with terraform 'true'.
  const cases = {
    'a source file beside documentation': [['docs/a.md', 'apps/backend/src/a.ts'], 'false', 'false', [true, true, false, true, true]],
    'a docs JSON file': [['docs/clinical-validation/r.json'], 'false', 'false', [true, true, false, true, true]],
    'markdown outside docs that tests read': [['knowledge/lab-report-reader/v2-handoff/ORIGIN.md'], 'false', 'false', [true, true, false, true, true]],
    'a workflow change': [['.github/workflows/ci.yml'], 'true', 'false', [true, true, true, true, true]],
    'a terraform change (outside the image)': [['infrastructure/terraform/api.tf'], 'true', 'false', [true, true, true, false, true]],
    'a frontend-only change skips terraform and the image': [['apps/frontend/src/a.tsx'], 'false', 'false', [true, true, false, false, false]],
    'a backend change skips only terraform': [['apps/backend/src/a.ts'], 'false', 'false', [true, true, false, true, true]],
  };
  for (const [label, [files, terraform, postgres, expected]] of Object.entries(cases)) {
    assert.deepEqual(scope(decide(prEnv(files, { terraform, postgres }))), expected, label);
  }
});

test('a rename out of code into documentation is not documentation only, and a deleted document is', () => {
  // paths-filter lists a rename as a delete plus an add, so both paths reach the classifier.
  assert.deepEqual(scope(decide(prEnv(['apps/x.ts', 'docs/x.md'], { terraform: 'false', postgres: 'false' }))), [true, true, false, true, true]);
  assert.deepEqual(scope(decide(prEnv(['docs/old.md'], { terraform: 'false', postgres: 'false' }))), [false, true, false, false, false]);
});

test('the terraform and postgres decisions read the filter outputs; a missing filter falls back to the predicates', () => {
  const infra = ['infrastructure/terraform/api.tf'];
  assert.equal(decide(prEnv(infra, { terraform: 'true', postgres: 'false' })).terraform, true, 'the filter says infrastructure changed');
  assert.equal(decide(prEnv(infra, { terraform: '', postgres: 'false' })).terraform, true, 'no filter output: the predicate decides');
  assert.equal(decide(prEnv(['apps/backend/src/a.ts'], { terraform: 'true', postgres: 'false' })).terraform, true, 'a filter that says true is believed');
  assert.equal(
    decide(prEnv(infra, { terraform: 'false', postgres: 'false' })).terraform,
    false,
    'a filter that says false is believed; the filter patterns are pinned to the predicates by scopeProblems below',
  );
  const fixture = ['scripts/test-fixtures/lifecycle.test.cjs'];
  assert.equal(decide(prEnv(fixture, { terraform: 'false', postgres: 'true' })).postgres, true, 'the filter says a PostgreSQL input changed');
  assert.equal(decide(prEnv(fixture, { terraform: 'false', postgres: '' })).postgres, true, 'no filter output: the predicate decides');
  assert.equal(decide(prEnv(['apps/backend/src/a.ts'], { terraform: 'false', postgres: 'false' })).postgres, false, 'a code change leaves the standalone profile to the nightly');
});

test('a push to main with an armed release still builds the image on a documentation-only change', () => {
  const push = { ...prEnv(['docs/a.md'], { terraform: 'false', postgres: 'false' }), GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', RELEASE_ENABLED: 'true' };
  assert.deepEqual(scope(decide(push)), [false, true, false, true, false]);
  assert.equal(decide({ ...push, REUSE: 'true' }).archive, true, 'an armed release still builds the image on a reused push');
  assert.equal(decide({ ...push, RELEASE_ENABLED: 'false', REUSE: 'true' }).archive, false);
});

test('reuse skips everything; without it, merge_group, the nightly and a manual run are the complete run', () => {
  const reused = decide(prEnv(['apps/backend/src/a.ts'], { terraform: 'true', postgres: 'true', reuse: 'true' }));
  assert.deepEqual([reused.heavy, reused.guards, reused.terraform, reused.postgres, reused.archive, reused.services], [false, false, false, false, false, false], reused.reason);
  for (const event of ['merge_group', 'schedule', 'workflow_dispatch']) {
    const r = decide({ GITHUB_EVENT_NAME: event, GITHUB_REF: 'refs/heads/main', CHANGED_FILES: '', TERRAFORM: '', POSTGRES: '', REUSE: '', RELEASE_ENABLED: 'false' });
    assert.deepEqual(scope(r).concat(r.postgres), [true, true, true, true, true, true], event);
  }
});

test('a run that cannot read its changed files runs everything (controls)', () => {
  for (const changed of ['', 'not json', '[]', '[7]', '["/etc/passwd"]', '["docs/../apps/a.md"]']) {
    const r = decide({ ...prEnv([]), CHANGED_FILES: changed });
    assert.deepEqual(scope(r).concat(r.postgres), [true, true, true, true, true, true], changed);
  }
  const noList = decide({ GITHUB_EVENT_NAME: 'pull_request', CHANGED_FILES: '', TERRAFORM: '', POSTGRES: '', REUSE: '', RELEASE_ENABLED: 'false' });
  assert.equal(noList.heavy, true, 'the filter step skipped: everything');
});

test('main writes the six outputs and a summary that names no value beyond ids', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'scope-classify-out-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const GITHUB_OUTPUT = join(dir, 'output'),
    GITHUB_STEP_SUMMARY = join(dir, 'summary');
  writeFileSync(GITHUB_OUTPUT, '');
  writeFileSync(GITHUB_STEP_SUMMARY, '');
  const result = main({ ...prEnv(['docs/a.md'], { terraform: 'false', postgres: 'false' }), GITHUB_OUTPUT, GITHUB_STEP_SUMMARY });
  assert.equal(result.heavy, false);
  assert.equal(readFileSync(GITHUB_OUTPUT, 'utf8'), 'heavy=false\nguards=true\nterraform=false\npostgres=false\narchive=false\nservices=false\n');
  assert.match(readFileSync(GITHUB_STEP_SUMMARY, 'utf8'), /only documentation changed/);
  assert.throws(() => main({ ...prEnv(['docs/a.md']) }), /GITHUB_OUTPUT/, 'no output file must fail the step, so `changes` fails and every job runs');
});

// ---- ci.yml: who may be skipped, and by what ----

const CONDITION = {
  verify: guardsCondition,
  'service-memory': servicesCondition,
  'service-postgres': postgresCondition,
  'service-postgres-s3': servicesCondition,
  'service-worker': servicesCondition,
  'browser-mobile': heavyCondition,
  'browser-desktop': heavyCondition,
  'browser-demo': heavyCondition,
  terraform: terraformCondition,
  'terraform-lint': terraformCondition,
};
/** The steps of verify that only a code change needs. The install, guard builds, and the three guards that read documentation (test:infra, test:ci-config, check:workflows) are not here and carry no condition: test:infra loads the backend's config loader, which needs zod. */
const HEAVY_STEPS = ['Cache the FHIR validator, the IG and its packages', 'Production builds', 'Parallel heavy checks'];
const PARALLEL_HEAVY_COMMANDS = [
  'node scripts/workspace-build/workspace.cjs run typecheck --except frontend',
  'pnpm lint',
  'pnpm test:scripts && node scripts/workspace-build/workspace.cjs run test --except backend,worker',
  'node --test scripts/local-review/personas.test.cjs',
  'pnpm --filter @telesphoros/smart-pilot test:ig',
  'pnpm --filter @telesphoros/frontend check:chunks',
  'pnpm --filter @telesphoros/backend knowledge:verify --production --allow-empty',
];
const draftCondition = '${{ github.event.pull_request.draft != true }}';
const secretScanCondition = "${{ !cancelled() && needs.changes.result != 'skipped' }}";
const lines = (block, key) => block.match(new RegExp(`^    ${key}:.*$`, 'gm')) ?? [];

/** The documentation-only run of verify: which steps it keeps. */
function verifyStepProblems(text) {
  const problems = [];
  const steps = jobOf(text, 'verify')
    .split(/^      - /m)
    .slice(1);
  const named = (name) => steps.find((st) => st.startsWith(`name: ${name}\n`)) ?? '';
  for (const name of HEAVY_STEPS) if (!named(name).includes(`        if: ${heavyStepCondition}\n`)) problems.push(`${name} must be skipped by the heavy step condition`);
  const parallelHeavy = named('Parallel heavy checks');
  if (!parallelHeavy.includes('node .github/ci/run-parallel.mjs')) problems.push('Parallel heavy checks must run via node .github/ci/run-parallel.mjs');
  for (const cmd of PARALLEL_HEAVY_COMMANDS) {
    if (!parallelHeavy.includes(cmd)) problems.push(`Parallel heavy checks must run ${cmd}`);
  }
  for (const st of steps) {
    const conditions = st.match(/^        if:.*$/gm) ?? [];
    const name = st.match(/^name: (.*)$/m)?.[1];
    if (conditions.length && !HEAVY_STEPS.includes(name)) problems.push(`step ${name ?? st.split('\n')[0]} may not be conditional`);
    if (conditions.length > 1 || (conditions.length && conditions[0] !== `        if: ${heavyStepCondition}`))
      problems.push(`step ${name} carries a condition other than the heavy step condition`);
  }
  const runsCommand = (st, command) =>
    st.includes(`run: ${command}\n`) ||
    st.endsWith(`run: ${command}`) ||
    (st.includes('node .github/ci/run-parallel.mjs') && new RegExp(`::\\s*${command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`, 'm').test(st));
  for (const command of [
    'pnpm install --frozen-lockfile',
    'pnpm --filter @telesphoros/shared-types build',
    'pnpm --filter @telesphoros/ai-service build',
    'pnpm test:infra',
    'pnpm test:ci-config',
    'pnpm check:workflows',
  ]) {
    const step = steps.filter((st) => runsCommand(st, command));
    if (step.length !== 1 || /^        (?:if|continue-on-error):/m.test(step[0])) problems.push(`${command} must run, unconditionally, in every verify run`);
  }
  return problems;
}

/** The filter patterns paths-filter must list, per filter: they are the ANY-quantified form of the predicates in scope-classify.mjs. */
const FILTER_PATTERNS = {
  terraform: ["'infrastructure/**'", "'.tflint.hcl'", "'.github/**'"],
  postgres: [
    "'scripts/test-fixtures/**'",
    "'scripts/local-review/**'",
    "'scripts/check-without-reader.sh'",
    "'apps/backend/migrations/**'",
    "'apps/backend/test/helpers/reader-engine*'",
    "'apps/backend/test/helpers/fixture-*'",
    "'apps/backend/test/helpers/spec-deadline.*'",
  ],
  all: ["'**'"],
};
/** The steps of the changes job, keyed by their step id (or by name where a step has no id). */
function changesSteps(text) {
  const job = jobOf(text, 'changes');
  const steps = job.split(/^      - /m).slice(1);
  return { job, steps, byId: (id) => steps.find((st) => st.includes(`id: ${id}\n`)) ?? '', byName: (name) => steps.find((st) => st.startsWith(`name: ${name}\n`)) ?? '' };
}

/** Everything a skipped job could be mistaken for: only the named jobs carry the scope condition, nothing else does, and `changes` is built as reviewed. */
export function scopeProblems(text) {
  const problems = [];
  const need = (ok, label) => {
    if (!ok) problems.push(label);
  };
  for (const [key, condition] of Object.entries(CONDITION)) {
    const block = jobOf(text, key);
    need(block !== '', `${key} exists`);
    need(lines(block, 'if').join('\n') === `    if: ${condition}`, `${key} is skipped only by its own scope condition`);
    need(
      lines(block, 'needs').join('\n') ===
        (key.startsWith('service-') || key.startsWith('browser-') || ['verify', 'terraform', 'terraform-lint'].includes(key) ? '    needs: changes' : ''),
      `${key} waits for changes`,
    );
  }
  problems.push(...verifyStepProblems(text));
  const image = jobOf(text, 'image');
  need(
    lines(image, 'if').join('\n') === `    if: ${archiveCondition}` && lines(image, 'needs').join('\n') === '    needs: changes',
    'image is skipped only by the archive condition',
  );
  const scan = jobOf(text, 'secret-scan');
  need(
    scan !== '' && lines(scan, 'if').join('\n') === `    if: ${secretScanCondition}` && lines(scan, 'needs').join('\n') === '    needs: changes',
    'secret-scan is skipped only when the changes job was skipped (a draft)',
  );
  need(/^    if: always\(\) && !\(needs\.service-memory\.result == 'skipped'/m.test(jobOf(text, 'database-and-storage')), 'the joining gate is skipped only with all producers');
  need(
    /^    if: always\(\) && !\(needs\.browser-mobile\.result == 'skipped' && needs\.browser-desktop\.result == 'skipped' && needs\.browser-demo\.result == 'skipped'\)$/m.test(
      jobOf(text, 'browser'),
    ),
    'the browser joining gate is skipped only with all browser producers',
  );
  need(/^    needs: \[browser-mobile, browser-desktop, browser-demo\]$/m.test(jobOf(text, 'browser')), 'the browser joining gate waits for all three browser jobs');
  const { job: changes, byId, byName } = changesSteps(text);
  need(changes !== '', 'the changes job exists');
  need(
    /^    permissions:\n(?:      #.*\n)*      contents: read\n(?:      #.*\n)*      actions: read\n(?:      #.*\n)*      pull-requests: read\n/m.test(changes),
    'changes reads contents, actions and pull requests only (paths-filter lists a pull request through the API)',
  );
  need(lines(changes, 'needs').length === 0 && lines(changes, 'continue-on-error').length === 0, 'changes depends on nothing and cannot swallow failure');
  need(lines(changes, 'if').join('\n') === `    if: ${draftCondition}`, 'changes is skipped only for a draft pull request');
  const on = text.split(/^on:\s*$/m)[1]?.split(/^\S/m)[0] ?? '';
  need(on.includes('  pull_request:\n    types: [opened, synchronize, reopened, ready_for_review]\n'), 'a draft marked ready starts a run (ready_for_review)');
  need(/^  merge_group:\s*$/m.test(on), 'merge_group trigger exists for GitHub Merge Queue');
  need(/fetch-depth: 0\n/.test(changes) && /persist-credentials: false\n/.test(changes), 'changes sees the history it compares and keeps no credentials');
  const filter = byId('filter');
  need(filter !== '' && /uses: dorny\/paths-filter@[0-9a-f]{40} # v\d+\.\d+\.\d+/.test(filter), 'changes lists the changed files with a pinned paths-filter');
  need(filter.includes("        if: ${{ github.event_name == 'pull_request' || github.event_name == 'push' }}\n"), 'the filter step runs only for a pull request or a push');
  need(filter.includes('          list-files: json\n'), 'the filter lists files as JSON for the classifier');
  for (const [name, patterns] of Object.entries(FILTER_PATTERNS)) {
    for (const pattern of patterns) need(filter.includes(pattern), `the ${name} filter lists ${pattern}`);
  }
  const nightly = byId('nightly');
  need(
    nightly !== '' &&
      nightly.includes("        if: ${{ github.event_name == 'schedule' }}\n") &&
      nightly.includes('run: node .github/ci/nightly-reuse.mjs\n') &&
      /GH_TOKEN: \$\{\{ github\.token \}\}/.test(nightly),
    'the nightly reuse step runs nightly-reuse.mjs on schedule, with the job token',
  );
  const merge = byId('merge');
  need(
    merge !== '' &&
      merge.includes("        if: ${{ github.event_name == 'push' && github.ref == 'refs/heads/main' }}\n") &&
      merge.includes('run: node .github/ci/merge-reuse.mjs\n') &&
      /GH_TOKEN: \$\{\{ github\.token \}\}/.test(merge),
    'the merge reuse step runs merge-reuse.mjs on a push to main, with the job token',
  );
  const scopeStep = byId('scope');
  need(scopeStep !== '' && scopeStep.includes('run: node .github/ci/scope-classify.mjs\n'), 'the scope step runs scope-classify.mjs');
  need(scopeStep.includes('          REUSE: ${{ steps.nightly.outputs.reuse || steps.merge.outputs.reuse }}\n'), 'the scope step reads the reuse flag');
  need(scopeStep.includes('          CHANGED_FILES: ${{ steps.filter.outputs.all_files }}\n'), 'the scope step reads the full changed-files list');
  need(
    scopeStep.includes('          TERRAFORM: ${{ steps.filter.outputs.terraform }}\n') && scopeStep.includes('          POSTGRES: ${{ steps.filter.outputs.postgres }}\n'),
    'the scope step reads the terraform and postgres filter outputs',
  );
  need(scopeStep.includes("          RELEASE_ENABLED: ${{ vars.IMAGE_RELEASE_ROLE_ARN != '' }}\n"), 'the scope step reads whether a release is armed');
  need(!scopeStep.includes('GH_TOKEN'), 'the scope step reads no API and takes no token');
  const outputs =
    changes
      .match(/^    outputs:\n((?: {6}\S.*\n)+)/m)?.[1]
      .trimEnd()
      .split('\n') ?? [];
  need(
    JSON.stringify(outputs) === JSON.stringify(['heavy', 'guards', 'terraform', 'postgres', 'archive', 'services'].map((k) => `      ${k}: \${{ steps.scope.outputs.${k} }}`)),
    'changes exposes exactly the six outputs',
  );
  const everyUse = [...text.matchAll(/needs\.changes\.[^\s)]*/g)].map((m) => m[0]);
  need(
    everyUse.every((u) =>
      ['heavy', 'guards', 'terraform', 'postgres', 'archive', 'services']
        .map((k) => `needs.changes.outputs.${k}`)
        .concat('needs.changes.result')
        .includes(u),
    ),
    'jobs read only the six outputs and the result',
  );
  need(on.includes("  schedule:\n    - cron: '41 7 * * *'\n  workflow_dispatch:\n"), 'the nightly and the manual run exist');
  need(
    /^    needs: \[service-memory, service-postgres, service-postgres-s3, service-worker, changes\]$/m.test(jobOf(text, 'database-and-storage')),
    'the joining gate reads the scope that narrows its expected profiles',
  );
  return problems;
}

test('only the reviewed jobs can be skipped by the scope, and secret-scan never is', () => {
  assert.deepEqual(scopeProblems(workflow), []);
});

test('the scope structure check turns red for each way a gate could be skipped wrongly (controls)', () => {
  const verify = jobOf(workflow, 'verify');
  const terraform = jobOf(workflow, 'terraform');
  const scan = jobOf(workflow, 'secret-scan');
  const changes = jobOf(workflow, 'changes');
  const swap = (block, from, to) => {
    assert.ok(block.includes(from), from);
    return workflow.replace(block, block.replace(from, to));
  };
  const mutations = {
    'a failed changes job skips the gate': swap(verify, " || needs.changes.result == 'failure'", ''),
    'implicit success() skips on a changes failure': swap(verify, '!cancelled() && (', 'success() && ('),
    'draft logic in a job condition': swap(verify, "needs.changes.outputs.heavy == 'true'", "needs.changes.outputs.heavy == 'true' && github.event.pull_request.draft == false"),
    'a gate that no longer waits for changes': swap(terraform, '    needs: changes\n', ''),
    'secret-scan follows the heavy output': swap(scan, "needs.changes.result != 'skipped'", "needs.changes.outputs.heavy == 'true'"),
    'secret-scan skipped when changes fails': swap(scan, '!cancelled() && ', ''),
    'secret-scan runs on drafts': swap(scan, '    needs: changes\n', ''),
    'a draft marked ready starts no run': workflow.replace('    types: [opened, synchronize, reopened, ready_for_review]\n', '    types: [opened, synchronize, reopened]\n'),
    'merge_group trigger removed': workflow.replace('  merge_group:\n', ''),
    'drafts run the whole workflow': swap(changes, '    if: ${{ github.event.pull_request.draft != true }}\n', ''),
    'the draft check reads the wrong field': swap(changes, 'draft != true', 'draft == false'),
    'changes can write': swap(changes, 'actions: read', 'actions: write'),
    'changes loses the pull-requests read the filter needs': swap(changes, '      pull-requests: read\n', ''),
    'changes sees only a shallow history': swap(changes, 'fetch-depth: 0', 'fetch-depth: 1'),
    'changes is optional': swap(changes, '    timeout-minutes: 5\n', '    timeout-minutes: 5\n    continue-on-error: true\n'),
    'another script decides': swap(changes, 'node .github/ci/scope-classify.mjs', 'node .github/ci/other.mjs'),
    'the filter step is removed': workflow.replace(
      /      - name: List the changed files by area\n(?:.*\n)*?      - name: Reuse an earlier nightly/,
      '      - name: Reuse an earlier nightly',
    ),
    'the filter step runs on every event': swap(changes, "        if: ${{ github.event_name == 'pull_request' || github.event_name == 'push' }}\n", ''),
    'the terraform filter loses .github/**': swap(changes, "              - '.github/**'\n", ''),
    'the postgres filter loses the migrations': swap(changes, "              - 'apps/backend/migrations/**'\n", ''),
    'the nightly reuse step is removed': workflow.replace(
      /      - name: Reuse an earlier nightly at this commit\n(?:.*\n)*?      - name: Reuse the proof/,
      '      - name: Reuse the proof',
    ),
    'the merge reuse step is removed': workflow.replace(
      /      - name: Reuse the proof for this push to main\n(?:.*\n)*?      - name: Decide the scope/,
      '      - name: Decide the scope',
    ),
    'the scope step loses the reuse input': swap(changes, '          REUSE: ${{ steps.nightly.outputs.reuse || steps.merge.outputs.reuse }}\n', ''),
    'the scope step loses the changed-files input': swap(changes, '          CHANGED_FILES: ${{ steps.filter.outputs.all_files }}\n', ''),
    'an extra output leaks in': swap(changes, '      archive:', '      docs: ${{ steps.scope.outputs.docs }}\n      archive:'),
    'the joining gate always runs even with nothing to join (old shape)': workflow.replace(/    if: always\(\) && !\(needs\.service-memory.*\n/, '    if: always()\n'),
    'a documentation-only run skips the unconditional guards': workflow.replace(
      '      - name: Unconditional guards (infra, CI config, workflows)\n',
      `      - name: Unconditional guards (infra, CI config, workflows)\n        if: \${{ needs.changes.outputs.heavy == 'true' }}\n`,
    ),
    'the shared types are not built on a documentation-only change, so test:infra cannot import the configuration loader': workflow.replace(
      '        run: pnpm --filter @telesphoros/shared-types build',
      `        if: \${{ needs.changes.outputs.heavy == 'true' }}\n        run: pnpm --filter @telesphoros/shared-types build`,
    ),
    'the AI library is not built on a documentation-only change, so the configuration loader cannot import it': workflow.replace(
      '        run: pnpm --filter @telesphoros/ai-service build',
      `        if: \${{ needs.changes.outputs.heavy == 'true' }}\n        run: pnpm --filter @telesphoros/ai-service build`,
    ),
    'the AI library is no longer built before the tripwire': workflow.replace(
      '      - name: Build the AI library the configuration loader imports\n        run: pnpm --filter @telesphoros/ai-service build\n',
      '',
    ),
    'the CI configuration guard is dropped from unconditional guards': workflow.replace('          CI configuration tripwire :: pnpm test:ci-config\n', ''),
    'the workflow pack checker is dropped, though it reads docs/engineering/workflows.md': workflow.replace('          Agent workflow pack :: pnpm check:workflows\n', ''),
    'the install is skipped on a documentation-only change, which test:infra cannot survive': swap(
      verify,
      '      - name: Install locked dependencies\n',
      `      - name: Install locked dependencies\n        if: \${{ needs.changes.outputs.heavy == 'true' || needs.changes.result == 'failure' }}\n`,
    ),
    'parallel heavy checks are no longer skipped when only documentation changed': swap(
      verify,
      `      - name: Parallel heavy checks\n        if: \${{ needs.changes.outputs.heavy == 'true' || needs.changes.result == 'failure' }}\n`,
      '      - name: Parallel heavy checks\n',
    ),
    'lint is silently dropped from parallel heavy checks': workflow.replace('          Lint :: pnpm lint\n', ''),
    'verify is skipped by the heavy output (a documentation-only change would then skip the docs guards)': swap(
      verify,
      "needs.changes.outputs.guards == 'true'",
      "needs.changes.outputs.heavy == 'true'",
    ),
    'the standalone PostgreSQL profile follows the heavy output (it would then run on every pull request)': swap(
      jobOf(workflow, 'service-postgres'),
      "needs.changes.outputs.postgres == 'true'",
      "needs.changes.outputs.heavy == 'true'",
    ),
    'the nightly is removed': workflow.replace("  schedule:\n    - cron: '41 7 * * *'\n  workflow_dispatch:\n", ''),
    'the joining gate stops reading the scope': workflow.replace(
      'needs: [service-memory, service-postgres, service-postgres-s3, service-worker, changes]',
      'needs: [service-memory, service-postgres, service-postgres-s3, service-worker]',
    ),
    'terraform follows the heavy output': swap(terraform, "needs.changes.outputs.terraform == 'true'", "needs.changes.outputs.heavy == 'true'"),
  };
  for (const [label, text] of Object.entries(mutations)) {
    assert.notEqual(text, workflow, `${label}: the mutation must change the workflow`);
    assert.ok(scopeProblems(text).length > 0, `${label} must be reported`);
  }
});

test('the scope conditions keep the failure arm and the status function that make a crashed changes job run everything', () => {
  // `!cancelled()` stops GitHub adding an implicit success(), and the failure arm turns a crashed changes job into "run". Both are pinned as text
  // here and by scopeProblems above, because GitHub's evaluation itself cannot run offline (reported in docs/ops/ci-cd.md).
  for (const condition of [heavyCondition, servicesCondition, guardsCondition, terraformCondition, archiveCondition]) {
    assert.ok(condition.startsWith('${{ !cancelled() && (') && condition.includes("|| needs.changes.result == 'failure') }}"));
  }
  assert.ok(gateCondition.startsWith('always() && !('));
});

test('required-check list matches the ruleset', () => {
  const required = ruleset.rules.find((r) => r.type === 'required_status_checks').parameters.required_status_checks.map((c) => c.context);
  assert.deepEqual([...requiredChecks].sort(), [...required].sort());
  const mutated = [...requiredChecks];
  mutated.pop();
  assert.notDeepEqual([...mutated].sort(), [...required].sort(), 'control: a shortened list would be caught by the comparison above');
});
