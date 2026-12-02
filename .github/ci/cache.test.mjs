import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const workflow = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8');
const dockerfile = readFileSync(new URL('../../infrastructure/docker/api.Dockerfile', import.meta.url), 'utf8');
const gitleaksPin = readFileSync(new URL('./gitleaks.version', import.meta.url), 'utf8');
const job = (text, name) => text.split(new RegExp(`^  ${name}:\\s*$`, 'm'))[1]?.split(/^  [a-z][a-z0-9-]*:\s*$/m)[0] ?? '';

function cacheProblems(text, image, pin = gitleaksPin, manifests = manifestsNow) {
  const problems = [];
  const scan = job(text, 'secret-scan');
  if (!/cache: true\n\s+cache-dependency-path: \.github\/ci\/gitleaks\.version\n/.test(scan)) problems.push('Go cache tracks the pinned install configuration');
  const install = scan.match(/run: go install github\.com\/zricethezav\/gitleaks\/v8@(\S+)/)?.[1];
  if (!install || !/^v\d+\.\d+\.\d+$/.test(install) || pin.trim() !== install || scan.match(/- name: Install gitleaks (\S+)/)?.[1] !== install) problems.push('the version file, the install command and the step name name one gitleaks version');
  for (const name of ['Install gitleaks v8.30.1', 'Scan the full history']) {
    const step = scan.split(/^      - /m).find(s => s.startsWith('name: ' + name + '\n')) ?? '';
    if (!step || /^        (?:if|continue-on-error):/m.test(step)) problems.push('scan and install must run on a cache hit');
  }
  for (const key of ['browser-mobile', 'browser-desktop', 'browser-demo']) {
    const browser = job(text, key);
    if (!browser.includes('key: playwright-${{ runner.os }}-${{ runner.arch }}-${{ steps.playwright-version.outputs.version }}')) problems.push(key + ' cache follows installed Playwright and architecture');
  }
  const verify = job(text, 'verify');
  const fhirCache = verify.indexOf('- name: Cache the FHIR validator, the IG and its packages');
  const fhirRun = verify.indexOf('FHIR_ARTIFACT_DIR="$HOME/.cache/telesphoros-fhir-ig" pnpm --filter @telesphoros/smart-pilot test:ig');
  if (!verify.includes("key: fhir-ig-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('packages/smart-pilot/test/fhir-ig/validate.mjs') }}")) problems.push('FHIR IG cache follows the script that pins its artifacts, and architecture');
  if (!/path: \|\n\s+~\/\.fhir\/packages\n\s+~\/\.cache\/telesphoros-fhir-ig\n/.test(verify)) problems.push('FHIR IG cache holds the validator packages and the pinned downloads');
  if (fhirCache < 0 || fhirRun < fhirCache) problems.push('the IG validation reads its artifacts from the cache restored before it');
  const build = job(text, 'image');
  if (!build.includes('cache-from: type=gha,scope=api-amd64-v1,timeout=2m') || !build.includes('cache-to: type=gha,scope=api-amd64-v1,mode=max,ignore-error=true,timeout=2m')) problems.push('bounded scoped image cache');
  // The image's build stage: the fetch reads only the lockfile and the workspace file, the install only the manifests, and no step copies the whole context
  // or a whole top-level directory. So a source edit reruns neither, and an edit outside the image's named inputs reruns nothing (api.Dockerfile).
  const stage = image.split(/^FROM .* AS runtime_files$/m)[0].split('\n').filter(l => !l.trim().startsWith('#'));
  const [lock, fetch, installAt] = ['COPY pnpm-lock.yaml pnpm-workspace.yaml ./', 'RUN pnpm fetch --frozen-lockfile', 'RUN pnpm install --frozen-lockfile --offline'].map(s => stage.indexOf(s));
  if (lock < 0 || !(lock < fetch && fetch < installAt)) problems.push('source changes must not invalidate dependency fetch');
  const copied = [];
  for (const line of stage.slice(fetch + 1, installAt).filter(l => /^(?:COPY|ADD) /.test(l))) {
    const sources = line.trim().split(/\s+/).slice(1);
    const dest = sources.pop();
    for (const source of sources) {
      copied.push(source);
      if (dest !== (dirname(source) === '.' ? './' : dirname(source) + '/')) problems.push(`the install input ${source} must keep its place in the workspace`);
    }
  }
  if (JSON.stringify(copied.sort()) !== JSON.stringify(['.npmrc', 'package.json', ...manifests].sort())) problems.push('the install must read exactly the root manifest, .npmrc and every workspace manifest');
  if (stage.some(l => /^ADD /.test(l) || /^COPY (?:--\S+ )*(?:\.|\.\/|[a-z-]+\/?) /.test(l))) problems.push('the build stage must not copy the whole context or a whole top-level directory');
  return problems;
}

/** Every workspace package's package.json, from pnpm-workspace.yaml's `dir/*` globs: what pnpm checks against the lockfile at install. */
function workspaceManifests() {
  const root = new URL('../../', import.meta.url);
  const workspace = readFileSync(new URL('pnpm-workspace.yaml', root), 'utf8').split(/^\S.*:\s*$/m)[1] ?? '';
  const entries = [...workspace.matchAll(/^\s+- (.*)$/gm)].map(m => m[1].trim());
  assert.ok(entries.length > 0 && entries.every(e => /^"[a-z/-]+\/\*"$/.test(e)), 'pnpm-workspace.yaml packages must be "dir/*" globs this test can expand');
  return entries.flatMap(e => {
    const dir = e.slice(1, -3);
    return readdirSync(new URL(dir + '/', root)).map(name => `${dir}/${name}/package.json`).filter(file => existsSync(new URL(file, root)));
  });
}
const manifestsNow = workspaceManifests();

test('dependency caches preserve fresh installation/scanning and isolate Docker dependency inputs', () => {
  assert.deepEqual(cacheProblems(workflow, dockerfile), []);
  assert.deepEqual(lockfileCacheProblems(workflow), []);
  assert.match(workflow, /cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}/);
});

/** Every dependency cache is keyed by the file that decides its contents, so an unrelated edit cannot discard it and a changed lockfile cannot reuse it. */
function lockfileCacheProblems(text) {
  const problems = [];
  const pnpm = [...text.matchAll(/^( *)cache: pnpm\n(.*)\n/gm)];
  if (pnpm.length < 6) problems.push('expected every pnpm-using job to cache the store');
  for (const [, indent, next] of pnpm) if (next !== indent + 'cache-dependency-path: pnpm-lock.yaml') problems.push('a pnpm cache must be keyed by pnpm-lock.yaml');
  const pip = [...text.matchAll(/^( *)cache: pip\n(.*)\n/gm)];
  if (pip.length < 5) problems.push('expected every emulator job to cache pip downloads');
  for (const [, indent, next] of pip) if (next !== indent + 'cache-dependency-path: .github/ci/requirements.txt') problems.push('a pip cache must be keyed by the hashed requirements');
  if (/cache-dependency-path:.*\.github\/workflows\//.test(text)) problems.push('no cache may be keyed by a workflow file: every workflow edit would discard it');
  if (/key:.*(?:github\.sha|github\.run_id|github\.run_number)/.test(text)) problems.push('no cache key may contain a per-commit or per-run value');
  return problems;
}

test('lockfile-scoped caches: each pnpm and pip cache names its dependency file, none follows the workflow or the commit', () => {
  assert.deepEqual(lockfileCacheProblems(workflow), []);
  for (const [label, text] of Object.entries({
    'a pnpm cache keyed by the workflow': workflow.replace('cache-dependency-path: pnpm-lock.yaml', 'cache-dependency-path: .github/workflows/ci.yml'),
    'a pnpm cache with no explicit path': workflow.replace('          cache: pnpm\n          cache-dependency-path: pnpm-lock.yaml\n', '          cache: pnpm\n'),
    'a pip cache keyed by requirements.in': workflow.replace('cache-dependency-path: .github/ci/requirements.txt', 'cache-dependency-path: .github/ci/requirements.in'),
    'a browser key that follows the commit': workflow.replace('key: playwright-${{ runner.os }}', 'key: playwright-${{ github.sha }}-${{ runner.os }}'),
    'a Go cache keyed by the workflow again': workflow.replace('cache-dependency-path: .github/ci/gitleaks.version', 'cache-dependency-path: .github/workflows/ci.yml'),
  })) {
    assert.notEqual(text, workflow, label);
    assert.ok(lockfileCacheProblems(text).length + cacheProblems(text, dockerfile).length > 0, label + ' must be reported');
  }
  assert.ok(cacheProblems(workflow, dockerfile, 'v9.9.9\n').length > 0, 'a version file that disagrees with the install command must be reported');
  assert.ok(cacheProblems(workflow.replace('gitleaks/v8@v8.30.1', 'gitleaks/v8@v8.31.0'), dockerfile).length > 0, 'an install bump that leaves the version file behind must be reported');
});

test('cache controls reject stale browser keys, optional scanning and invalid layer order', () => {
  for (const [text, image] of [
    [workflow.replace('cache: true', 'cache: false'), dockerfile],
    [workflow.replace('steps.playwright-version.outputs.version', "hashFiles('pnpm-lock.yaml')"), dockerfile],
    [workflow.replace("hashFiles('packages/smart-pilot/test/fhir-ig/validate.mjs')", "hashFiles('pnpm-lock.yaml')"), dockerfile],
    [workflow.replace('            ~/.fhir/packages\n', ''), dockerfile],
    [workflow.replace('FHIR_ARTIFACT_DIR="$HOME/.cache/telesphoros-fhir-ig" ', ''), dockerfile],
    [workflow.replace('- name: Scan the full history\n', '- name: Scan the full history\n        if: false\n'), dockerfile],
    [workflow.replace('- name: Install gitleaks v8.30.1\n', '- name: Install gitleaks v8.30.1\n        if: false\n'), dockerfile],
    [workflow.replace('timeout=2m', 'timeout=20m'), dockerfile],
  ]) assert.ok(cacheProblems(text, image).length > 0);
});

test('the image build stage: fetch, then a manifest-only install, then named sources; never the whole context', () => {
  const install = 'RUN pnpm install --frozen-lockfile --offline';
  for (const [label, image, expected] of [
    ['the whole context before the fetch', dockerfile.replace('RUN pnpm fetch --frozen-lockfile', 'COPY . .\nRUN pnpm fetch --frozen-lockfile'), 'the build stage must not copy the whole context or a whole top-level directory'],
    ['the whole context before the install', dockerfile.replace(install, `COPY . .\n${install}`), 'the install must read exactly the root manifest, .npmrc and every workspace manifest'],
    ['the whole context after the install', dockerfile.replace('COPY apps/backend/src apps/backend/src', 'COPY ./ ./'), 'the build stage must not copy the whole context or a whole top-level directory'],
    ['a whole top-level directory', dockerfile.replace('COPY apps/backend/src apps/backend/src', 'COPY apps apps'), 'the build stage must not copy the whole context or a whole top-level directory'],
    ['an ADD', dockerfile.replace('COPY apps/backend/src apps/backend/src', 'ADD apps/backend/src apps/backend/src'), 'the build stage must not copy the whole context or a whole top-level directory'],
    ['a source before the install', dockerfile.replace(install, `COPY apps/backend/src apps/backend/src\n${install}`), 'the install must read exactly the root manifest, .npmrc and every workspace manifest'],
    ['a workspace manifest left out', dockerfile.replace('COPY packages/jobs/package.json packages/jobs/\n', ''), 'the install must read exactly the root manifest, .npmrc and every workspace manifest'],
    ['.npmrc left out', dockerfile.replace('COPY package.json .npmrc ./', 'COPY package.json ./'), 'the install must read exactly the root manifest, .npmrc and every workspace manifest'],
    ['a manifest copied to the wrong place', dockerfile.replace('COPY apps/worker/package.json apps/worker/', 'COPY apps/worker/package.json ./'), 'the install input apps/worker/package.json must keep its place in the workspace'],
    ['the fetch after the install', dockerfile.replace('RUN pnpm fetch --frozen-lockfile\n', '').replace(install, `${install}\nRUN pnpm fetch --frozen-lockfile`), 'source changes must not invalidate dependency fetch'],
  ]) {
    assert.notEqual(image, dockerfile, label);
    assert.ok(cacheProblems(workflow, image).includes(expected), `${label} must be reported`);
  }
  assert.ok(manifestsNow.includes('apps/backend/package.json') && manifestsNow.includes('infrastructure/lambda/staging-freshness/package.json'), 'the manifest list reads the real workspace');
  assert.ok(
    cacheProblems(workflow, dockerfile, gitleaksPin, [...manifestsNow, 'packages/example-new-pkg/package.json']).includes('the install must read exactly the root manifest, .npmrc and every workspace manifest'),
    'a new workspace package the image does not copy must be reported',
  );
});

test('the actual browser cache version command tracks package updates and refuses malformed metadata', () => {
  const browser = job(workflow, 'browser-mobile');
  const script = browser.match(/node <<'NODE'\n([\s\S]*?)^          NODE$/m)?.[1].replace(/^          /gm, '');
  assert.ok(script, 'execute the actual workflow command');
  const dir = mkdtempSync(join(tmpdir(), 'ci-browser-cache-'));
  try {
    const moduleDir = join(dir, 'node_modules/@playwright/test');
    mkdirSync(moduleDir, { recursive: true });
    for (const [i, version] of ['1.64.0', '1.65.0', '', '1.64', '1.64.0\nother=value'].entries()) {
      writeFileSync(join(moduleDir, 'package.json'), JSON.stringify({ version }));
      const output = join(dir, `output-${i}`);
      const result = spawnSync(process.execPath, ['-e', script], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output }, encoding: 'utf8' });
      if (i < 2) {
        assert.equal(result.status, 0, result.stderr);
        assert.equal(readFileSync(output, 'utf8'), `version=${version}\n`);
      } else {
        assert.notEqual(result.status, 0);
        assert.equal(existsSync(output), false, 'invalid metadata must not create a reusable cache key');
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
