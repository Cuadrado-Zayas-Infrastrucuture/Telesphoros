// Run with: node --test .github/ci/reuse.test.mjs   (part of pnpm test:ci-config)
// Controls for the reuse proofs (.github/ci/nightly-reuse.mjs, .github/ci/merge-reuse.mjs). A skip is only safe if the proof behind it is
// real, so every refusal below is checked on a real git repository where git is involved, and every structural rule has a mutation that must refuse.
// The scope decision that consumes the `reuse` flag is tested in scope-classify.test.mjs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { allRequiredPassed, githubApi, requiredChecks } from './reuse-api.mjs';
import { main as nightlyMain, proveNightly } from './nightly-reuse.mjs';
import { main as mergeMain, proveReuse } from './merge-reuse.mjs';
import { terraformChecks } from './scope-classify.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const ruleset = JSON.parse(read('../rulesets/main.json'));
const repository = 'owner/repo';

// ---- a real repository: main, a feature branch, and the merge commits GitHub would record ----

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reuse-repo-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'T',
    GIT_AUTHOR_EMAIL: 't@example.test',
    GIT_COMMITTER_NAME: 'T',
    GIT_COMMITTER_EMAIL: 't@example.test',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  };
  const git = (args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
  const commit = (file, text, message) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
    git(['add', file]);
    git(['commit', '-q', '-m', message]);
    return git(['rev-parse', 'HEAD']).trim();
  };
  git(['init', '-q', '-b', 'main']);
  return { dir, git, commit };
}

/** main: c0, c1 (adds m). feature cut from c0, adds f. Returns the commits and a way to merge them in the shapes GitHub produces. */
function history(t) {
  const r = repo(t);
  const c0 = r.commit('a', 'a', 'c0');
  r.git(['checkout', '-q', '-b', 'feature']);
  r.commit('f', 'f', 'f1');
  r.git(['checkout', '-q', 'main']);
  const c1 = r.commit('m', 'm', 'c1');
  return { ...r, c0, c1 };
}

const green = (sha) => ({
  workflow_runs: [
    {
      id: 700,
      head_sha: sha,
      event: 'pull_request',
      status: 'completed',
      conclusion: 'success',
      head_repository: { full_name: repository },
      repository: { full_name: repository },
    },
  ],
});
const jobsOf = (overrides = {}) => ({
  jobs: [...requiredChecks, 'service-memory', 'changes'].map((name) => ({ name, status: 'completed', conclusion: overrides[name] ?? 'success' })),
});
function apiFor({ runs, jobs = jobsOf(), seen = [] } = {}) {
  return async (path) => {
    seen.push(path);
    if (path.includes('/actions/workflows/ci.yml/runs')) return runs;
    if (/\/actions\/runs\/\d+\/jobs/.test(path)) return jobs;
    throw new Error('unexpected path ' + path);
  };
}
const pushEnv = (sha) => ({ GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: sha, GITHUB_REPOSITORY: repository, RELEASE_ENABLED: 'false' });

/** main with a pull request merged the way GitHub does it: the head contains main's tip, and the merge commit keeps the head's tree. */
function mergedUpToDate(t, featureFile) {
  const h = history(t);
  h.git(['checkout', '-q', 'feature']);
  if (featureFile) h.commit(featureFile, 'x', 'feature change');
  h.git(['merge', '-q', '--no-edit', 'main']);
  const head = h.git(['rev-parse', 'HEAD']).trim();
  h.git(['checkout', '-q', 'main']);
  h.git(['merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'feature']);
  return { ...h, head, merge: h.git(['rev-parse', 'HEAD']).trim() };
}

// ---- tree reuse, condition A: a merge_group run verified this commit ----

test('reuse: a commit verified by a complete merge_group run skips the post-merge push run, and incomplete merge_group runs are refused', async (t) => {
  const h = history(t);
  const mgRuns = (sha, overrides = {}) => ({
    workflow_runs: [
      {
        id: 800,
        head_sha: sha,
        event: 'merge_group',
        status: 'completed',
        conclusion: 'success',
        head_repository: { full_name: repository },
        repository: { full_name: repository },
        ...overrides,
      },
    ],
  });
  const ok = await proveReuse(pushEnv(h.c1), { git: h.git, api: apiFor({ runs: mgRuns(h.c1) }) });
  assert.ok(ok.run, ok.reason);
  assert.equal(ok.run.id, 800);
  assert.match(ok.reason, /verified by merge-queue run 800/);
  // Controls: any skipped/failed check or foreign repo on merge_group is refused.
  for (const [label, runs, jobs] of [
    ['skipped required check on merge_group', mgRuns(h.c1), jobsOf({ image: 'skipped' })],
    ['failed required check on merge_group', mgRuns(h.c1), jobsOf({ verify: 'failure' })],
    ['foreign repository on merge_group', mgRuns(h.c1, { head_repository: { full_name: 'attacker/repo' } }), jobsOf()],
  ]) {
    const refused = await proveReuse(pushEnv(h.c1), { git: h.git, api: apiFor({ runs, jobs }) });
    assert.equal(refused.run, null, label);
  }
});

// ---- tree reuse, condition B: the merge commit tree was verified by a pull-request run ----

test('reuse: an up-to-date pull request merged with a merge commit, whose run passed every required check, skips the push run', async (t) => {
  const h = mergedUpToDate(t);
  assert.equal(h.git(['rev-parse', `${h.merge}^{tree}`]), h.git(['rev-parse', `${h.head}^{tree}`]), 'the fixture must model the up-to-date case');
  const seen = [];
  const result = await proveReuse(pushEnv(h.merge), { git: h.git, api: apiFor({ runs: green(h.head), seen }) });
  assert.ok(result.run, result.reason);
  assert.equal(result.run.id, 700);
  assert.match(result.reason, /verified by pull-request run 700/);
  assert.ok(
    seen.some((p) => p.includes(`head_sha=${h.merge}`) && p.includes('event=merge_group')),
    'it checks merge_group for the landed commit first',
  );
  assert.ok(
    seen.some((p) => p.includes(`head_sha=${h.head}`) && p.includes('event=pull_request')),
    'it asks for the pull-request head, not the merge commit',
  );
});

test('reuse is refused: every missing proof runs everything (controls)', async (t) => {
  const h = mergedUpToDate(t);
  const run = { git: h.git, api: apiFor({ runs: green(h.head) }) };
  const refused = async (env, deps, pattern) => {
    const r = await proveReuse(env, deps);
    assert.equal(r.run, null, 'must not reuse: ' + r.reason);
    assert.match(r.reason, pattern);
  };
  await refused({ ...pushEnv(h.merge), GITHUB_EVENT_NAME: 'pull_request' }, run, /not a push to main/);
  await refused({ ...pushEnv(h.merge), GITHUB_EVENT_NAME: 'merge_group' }, run, /not a push to main/);
  await refused({ ...pushEnv(h.merge), GITHUB_REF: 'refs/heads/feature' }, run, /not a push to main/);
  await refused({ ...pushEnv(h.merge), GITHUB_SHA: 'not-a-sha' }, run, /unreadable/);
  await refused({ ...pushEnv(h.merge), GITHUB_REPOSITORY: 'no slash' }, run, /unreadable/);
  await refused(pushEnv(h.merge), { git: h.git, api: apiFor({ runs: { workflow_runs: [] } }) }, /no successful pull-request run/);
  await refused(pushEnv(h.merge), { git: h.git, api: apiFor({ runs: green('0'.repeat(40)) }) }, /no successful pull-request run/);
  for (const [label, change] of [
    ['failed run', { conclusion: 'failure' }],
    ['cancelled run', { conclusion: 'cancelled' }],
    ['unfinished run', { status: 'in_progress', conclusion: null }],
    ['push event', { event: 'push' }],
    ['fork head', { head_repository: { full_name: 'attacker/repo' } }],
    ['other repository', { repository: { full_name: 'attacker/repo' } }],
  ]) {
    const runs = green(h.head);
    Object.assign(runs.workflow_runs[0], change);
    await refused(pushEnv(h.merge), { git: h.git, api: apiFor({ runs }) }, /no successful pull-request run/);
  }
  for (const name of requiredChecks)
    for (const conclusion of ['skipped', 'failure', 'cancelled']) {
      if (conclusion === 'skipped' && terraformChecks.includes(name)) continue; // this merge changes no infrastructure: see the next test
      await refused(pushEnv(h.merge), { git: h.git, api: apiFor({ runs: green(h.head), jobs: jobsOf({ [name]: conclusion }) }) }, /no successful pull-request run/);
    }
  await refused(
    pushEnv(h.merge),
    { git: h.git, api: apiFor({ runs: green(h.head), jobs: { jobs: jobsOf().jobs.filter((j) => j.name !== 'browser') } }) },
    /no successful pull-request run/,
  );
  await refused(pushEnv(h.merge), { git: h.git, api: apiFor({ runs: green(h.head), jobs: { jobs: 'nope' } }) }, /no successful pull-request run/);
  // An API or git failure is not a proof: proveReuse throws, and main() turns that into reuse=false (see the main tests below).
  await assert.rejects(
    proveReuse(pushEnv(h.merge), {
      git: h.git,
      api: async () => {
        throw new Error('API answered 403');
      },
    }),
    /API answered 403/,
  );
  await assert.rejects(
    proveReuse(pushEnv(h.merge), {
      git: () => {
        throw new Error('no git');
      },
      api: apiFor({ runs: green(h.head) }),
    }),
    /no git/,
  );
});

test('reuse: terraform and terraform-lint skipped in the pull-request run count only when this push would skip them too', async (t) => {
  const skipped = jobsOf(Object.fromEntries(terraformChecks.map((name) => [name, 'skipped'])));
  const plain = mergedUpToDate(t);
  const r = await proveReuse(pushEnv(plain.merge), { git: plain.git, api: apiFor({ runs: green(plain.head), jobs: skipped }) });
  assert.ok(r.run, r.reason);
  assert.match(r.reason, /terraform, terraform-lint succeeded or were skipped as this push would skip them/);
  const gone = { jobs: jobsOf().jobs.filter((j) => j.name !== 'terraform') };
  assert.equal(
    (await proveReuse(pushEnv(plain.merge), { git: plain.git, api: apiFor({ runs: green(plain.head), jobs: gone }) })).run,
    null,
    'a missing terraform job is never proof',
  );
  for (const conclusion of ['failure', 'cancelled'])
    assert.equal(
      (await proveReuse(pushEnv(plain.merge), { git: plain.git, api: apiFor({ runs: green(plain.head), jobs: jobsOf({ terraform: conclusion }) }) })).run,
      null,
      conclusion,
    );
  for (const name of requiredChecks.filter((n) => !terraformChecks.includes(n)))
    assert.equal(
      (
        await proveReuse(pushEnv(plain.merge), {
          git: plain.git,
          api: apiFor({ runs: green(plain.head), jobs: { jobs: skipped.jobs.map((j) => (j.name === name ? { ...j, conclusion: 'skipped' } : j)) } }),
        })
      ).run,
      null,
      `${name} skipped`,
    );
  // Controls: the merge brings in an infrastructure, lint-configuration or workflow change, so this push would run terraform: the skip is a gap.
  for (const file of ['infrastructure/terraform/api.tf', '.tflint.hcl', '.github/workflows/ci.yml']) {
    const infra = mergedUpToDate(t, file);
    const refusedRun = await proveReuse(pushEnv(infra.merge), { git: infra.git, api: apiFor({ runs: green(infra.head), jobs: skipped }) });
    assert.equal(refusedRun.run, null, file);
    assert.match(refusedRun.reason, /no successful pull-request run/, file);
    assert.ok((await proveReuse(pushEnv(infra.merge), { git: infra.git, api: apiFor({ runs: green(infra.head) }) })).run, `${file}: all seven succeeded is still proof`);
  }
});

test('reuse: an image and service gate skipped in a frontend-only pull-request run count only when nothing the merge brings in reaches them', async (t) => {
  const skipped = jobsOf(Object.fromEntries([...terraformChecks, 'image', 'database-and-storage'].map((name) => [name, 'skipped'])));
  // Its own history, so the merge brings in nothing but the frontend file (the shared fixture's feature branch adds a root file).
  const front = repo(t);
  front.commit('apps/backend/a.ts', 'a', 'c0');
  front.git(['checkout', '-q', '-b', 'feature']);
  front.commit('apps/frontend/src/a.tsx', 'f', 'front');
  front.git(['checkout', '-q', 'main']);
  front.commit('apps/backend/b.ts', 'b', 'c1');
  front.git(['checkout', '-q', 'feature']);
  front.git(['merge', '-q', '--no-edit', 'main']);
  front.head = front.git(['rev-parse', 'HEAD']).trim();
  front.git(['checkout', '-q', 'main']);
  front.git(['merge', '-q', '--no-ff', '-m', 'Merge pull request #3', 'feature']);
  front.merge = front.git(['rev-parse', 'HEAD']).trim();
  const ok = await proveReuse(pushEnv(front.merge), { git: front.git, api: apiFor({ runs: green(front.head), jobs: skipped }) });
  assert.ok(ok.run, ok.reason);
  assert.match(ok.reason, /terraform, terraform-lint, image, database-and-storage succeeded or were skipped/);
  // Control: the plain fixture's merge brings in a root file, which is not outside the image or service surface, so a skipped check is a gap there.
  const plain = mergedUpToDate(t);
  assert.equal((await proveReuse(pushEnv(plain.merge), { git: plain.git, api: apiFor({ runs: green(plain.head), jobs: skipped }) })).run, null);
});

test('reuse is refused when the merge commit is not exactly the verified head (controls on real history)', async (t) => {
  // A pull request that was NOT brought up to date: the merge commit contains main's later change, so its tree was never tested.
  const stale = history(t);
  stale.git(['merge', '-q', '--no-ff', '-m', 'Merge pull request #2', 'feature']);
  const mergeStale = stale.git(['rev-parse', 'HEAD']).trim();
  const headStale = stale.git(['rev-parse', 'feature']).trim();
  const refused = await proveReuse(pushEnv(mergeStale), { git: stale.git, api: apiFor({ runs: green(headStale) }) });
  assert.equal(refused.run, null);
  assert.match(refused.reason, /tree differs/);

  // A fast-forward or squash lands one parent: no recorded head to compare.
  const single = history(t);
  assert.match((await proveReuse(pushEnv(single.c1), { git: single.git, api: apiFor({ runs: green(single.c0) }) })).reason, /1 parents/);

  // Same tree, but the head does not contain main's previous tip: equality could be a coincidence, so it is not proof.
  const odd = history(t);
  const tree = odd.git(['rev-parse', `${odd.c1}^{tree}`]).trim();
  const lookalike = odd.git(['commit-tree', tree, '-p', odd.c0, '-m', 'independent head with the same tree']).trim();
  const merged = odd.git(['commit-tree', tree, '-p', odd.c1, '-p', lookalike, '-m', 'merge']).trim();
  const unrelated = await proveReuse(pushEnv(merged), { git: odd.git, api: apiFor({ runs: green(lookalike) }) });
  assert.equal(unrelated.run, null);
  assert.match(unrelated.reason, /does not contain the previous main tip/);

  // An octopus merge records three parents.
  const three = odd.git(['commit-tree', tree, '-p', odd.c1, '-p', lookalike, '-p', odd.c0, '-m', 'octopus']).trim();
  assert.match((await proveReuse(pushEnv(three), { git: odd.git, api: apiFor({ runs: green(lookalike) }) })).reason, /3 parents/);
});

// ---- the shared proof shape and API reader ----

test('required-check list matches the ruleset, the jobs API check is strict, and skipped is never success', () => {
  const required = ruleset.rules.find((r) => r.type === 'required_status_checks').parameters.required_status_checks.map((c) => c.context);
  assert.deepEqual([...requiredChecks].sort(), [...required].sort());
  assert.equal(allRequiredPassed(jobsOf().jobs), true);
  for (const bad of [
    undefined,
    null,
    [],
    'x',
    jobsOf({ verify: 'skipped' }).jobs,
    jobsOf({ image: 'neutral' }).jobs,
    [...jobsOf().jobs, { name: 'verify', status: 'completed', conclusion: 'failure' }],
    jobsOf().jobs.map((j) => ({ ...j, status: 'in_progress' })),
  ])
    assert.equal(allRequiredPassed(bad), false);
  const mutated = [...requiredChecks];
  mutated.pop();
  assert.notDeepEqual([...mutated].sort(), [...required].sort(), 'control: a shortened list would be caught by the comparison above');
});

test('the API reader accepts only the fixed host, needs a token, and does not follow redirects', async () => {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ ok: 1 }) };
  };
  const good = { GH_TOKEN: 'synthetic-token', GITHUB_API_URL: 'https://api.github.com' };
  assert.deepEqual(await githubApi(good, request)('/repos/o/r/actions/runs/1/jobs'), { ok: 1 });
  assert.equal(calls[0].url, 'https://api.github.com/repos/o/r/actions/runs/1/jobs');
  assert.equal(calls[0].options.redirect, 'error');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  await assert.rejects(githubApi({ ...good, GITHUB_API_URL: 'https://evil.example' }, request)('/x'));
  await assert.rejects(githubApi({ GITHUB_API_URL: good.GITHUB_API_URL }, request)('/x'));
  await assert.rejects(githubApi(good, async () => ({ ok: false, status: 500 }))('/x'), /500/);
});

// ---- the nightly ----

const nightlyEnv = (sha) => ({ GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: sha, GITHUB_REPOSITORY: repository, RELEASE_ENABLED: 'true' });
const nightlyRun = (sha) => ({
  workflow_runs: [
    { id: 900, head_sha: sha, event: 'schedule', status: 'completed', conclusion: 'success', head_repository: { full_name: repository }, repository: { full_name: repository } },
  ],
});
const nightlyJobs = (overrides = {}) => ({
  jobs: [...requiredChecks, 'service-postgres', 'service-memory'].map((name) => ({ name, status: 'completed', conclusion: overrides[name] ?? 'success' })),
});

test('the nightly is the complete run, and is skipped only when an earlier nightly passed everything at the same commit', async () => {
  const sha = 'c'.repeat(40);
  const git = () => {
    throw new Error('the nightly reads no git history');
  };
  const full = await proveNightly(nightlyEnv(sha), { api: async () => ({ workflow_runs: [] }) });
  assert.equal(full.run, null, 'no earlier nightly: everything, standalone PostgreSQL included');
  const seen = [];
  const skipped = await proveNightly(nightlyEnv(sha), { api: apiFor({ runs: nightlyRun(sha), jobs: nightlyJobs(), seen }) });
  assert.ok(skipped.run, skipped.reason);
  assert.equal(skipped.run.id, 900);
  assert.ok(seen[0].includes(`head_sha=${sha}`) && seen[0].includes('event=schedule'));
  for (const [label, run, jobs] of [
    ['another commit', nightlyRun('d'.repeat(40)), nightlyJobs()],
    ['the PostgreSQL profile skipped', nightlyRun(sha), nightlyJobs({ 'service-postgres': 'skipped' })],
    ['the PostgreSQL profile missing', nightlyRun(sha), { jobs: nightlyJobs().jobs.filter((j) => j.name !== 'service-postgres') }],
    ['a required check failed', nightlyRun(sha), nightlyJobs({ browser: 'failure' })],
    ['a required check skipped (an earlier no-op nightly)', nightlyRun(sha), nightlyJobs({ verify: 'skipped' })],
  ]) {
    const r = await proveNightly(nightlyEnv(sha), { api: apiFor({ runs: run, jobs }) });
    assert.equal(r.run, null, label);
  }
  const wrongRef = await proveNightly({ ...nightlyEnv(sha), GITHUB_REF: 'refs/heads/feature' }, { api: apiFor({ runs: nightlyRun(sha), jobs: nightlyJobs() }) });
  assert.equal(wrongRef.run, null);
  await assert.rejects(
    proveNightly(nightlyEnv(sha), {
      api: async () => {
        throw new Error('API answered 500');
      },
    }),
    /API answered 500/,
  );
  assert.equal(
    (await proveNightly({ ...nightlyEnv(sha), GITHUB_EVENT_NAME: 'workflow_dispatch' }, { api: apiFor({ runs: nightlyRun(sha), jobs: nightlyJobs() }) })).run,
    null,
    'a manual run is never skipped',
  );
});

// ---- the reuse steps write one output and never fail on a refusal ----

function outputFile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'reuse-out-'));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const GITHUB_OUTPUT = join(dir, 'output');
  writeFileSync(GITHUB_OUTPUT, '');
  return { dir, GITHUB_OUTPUT };
}

test('nightly main writes reuse=true for a proved nightly and reuse=false otherwise', async (t) => {
  const sha = 'c'.repeat(40);
  const out = outputFile(t);
  const proved = await nightlyMain({ ...nightlyEnv(sha), ...out }, { api: apiFor({ runs: nightlyRun(sha), jobs: nightlyJobs() }) });
  assert.ok(proved.run);
  assert.equal(readFileSync(out.GITHUB_OUTPUT, 'utf8'), 'reuse=true\n');
  const unproved = await nightlyMain({ ...nightlyEnv(sha), ...out }, { api: async () => ({ workflow_runs: [] }) });
  assert.equal(unproved.run, null);
  assert.equal(readFileSync(out.GITHUB_OUTPUT, 'utf8'), 'reuse=true\nreuse=false\n');
  await assert.rejects(nightlyMain({ ...nightlyEnv(sha) }), /GITHUB_OUTPUT/, 'no output file must fail the step, so `changes` fails and every job runs');
});

test('merge main writes reuse=false when the proof cannot be read', async (t) => {
  const h = history(t);
  const out = outputFile(t);
  const noGit = await mergeMain(
    { ...pushEnv(h.c1), ...out },
    {
      git: () => {
        throw new Error('no git');
      },
      api: apiFor({ runs: { workflow_runs: [] } }),
    },
  );
  assert.equal(noGit.run, null);
  assert.equal(readFileSync(out.GITHUB_OUTPUT, 'utf8'), 'reuse=false\n');
  const noApi = await mergeMain(
    { ...pushEnv(h.c1), ...out },
    {
      git: h.git,
      api: async () => {
        throw new Error('API answered 403');
      },
    },
  );
  assert.equal(noApi.run, null);
  assert.equal(readFileSync(out.GITHUB_OUTPUT, 'utf8'), 'reuse=false\nreuse=false\n');
  await assert.rejects(mergeMain({ ...pushEnv(h.c1) }, { git: h.git, api: apiFor({ runs: { workflow_runs: [] } }) }), /GITHUB_OUTPUT/);
});
