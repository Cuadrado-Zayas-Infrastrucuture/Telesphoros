// Run with: pnpm test:ci-config
// Supply-chain rules for EVERY workflow file, not only ci.yml (audit findings INF-11 and INF-17, 2026-10-19). Like guard.test.mjs it reads text and cannot prove
// what GitHub or a registry will do; it stops the quiet ways a build input becomes movable:
//   - a workflow nobody reviewed for this list (a diagnostic one was merged once, despite its own "never merge" header),
//   - a container image or Go toolchain named by a tag that can be re-pointed,
//   - a Python package installed without a hash, or a scanner whose version moves with its wrapper,
//   - the scheduled rescan quietly becoming a merge gate, or quietly stopping.
// `supplyChainProblems` returns what is wrong with copies of the files (empty when nothing is); the controls run it on deliberately broken copies.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const dir = new URL('../workflows/', import.meta.url);
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const real = {
  workflows: Object.fromEntries(readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).sort().map((name) => [name, readFileSync(new URL(name, dir), 'utf8')])),
  requirementsIn: read('./requirements.in'),
  requirementsTxt: read('./requirements.txt'),
  dependabot: read('../dependabot.yml'),
  privateWorkflows: existsSync(new URL('./private-workflows.json', import.meta.url)) ? read('./private-workflows.json') : null,
};

/** The only workflow files allowed on main. Adding one means changing this line, in review. */
export const WORKFLOWS = ['ci.yml', 'e2e-storage.yml', 'rescan.yml', 'staging-frontend.yml'];

/**
 * A repository built on this one may add its own workflows by naming them, in its own review, in a file private-workflows.json
 * beside this one, as { "workflows": ["name.yml", ...] }. This repository has no such file, so its list is exactly WORKFLOWS. A listed workflow must exist, may not repeat a name above, and meets every rule below like any other.
 */
export function privateWorkflowNames(text) {
  if (text === null || text === undefined) return { names: [], problems: [] };
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { names: [], problems: ['.github/ci/private-workflows.json must be JSON'] };
  }
  const names = value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).join() === 'workflows' && Array.isArray(value.workflows) ? value.workflows : null;
  if (!names || names.length < 1 || names.length > 10 || !names.every((name) => typeof name === 'string' && /^[a-z0-9][a-z0-9-]*\.yml$/.test(name)) || new Set(names).size !== names.length) {
    return { names: [], problems: ['.github/ci/private-workflows.json must be exactly { "workflows": [one to ten distinct "name.yml"] }'] };
  }
  const repeated = names.filter((name) => WORKFLOWS.includes(name));
  if (repeated.length > 0) return { names: [], problems: [`.github/ci/private-workflows.json may not name a workflow already listed here: ${repeated.join(', ')}`] };
  return { names, problems: [] };
}

const code = (text) => text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
/** Each job of a workflow, as text starting with its id. */
const jobsOf = (text) => (text.split(/^jobs:\s*$/m)[1] ?? '').split(/^ {2}(?=[a-z][a-z0-9_-]*:\s*$)/m).filter((j) => /\S/.test(j));

export function supplyChainProblems({ workflows, requirementsIn, requirementsTxt, dependabot, privateWorkflows = null }) {
  const problems = [];
  const need = (ok, message) => { if (!ok) problems.push(message); };

  // INF-17: exactly the reviewed workflows, and the ones a repository built on this one names in review (privateWorkflowNames).
  const extra = privateWorkflowNames(privateWorkflows);
  problems.push(...extra.problems);
  const allowed = [...new Set([...WORKFLOWS, ...extra.names])];
  need(JSON.stringify(Object.keys(workflows).sort()) === JSON.stringify([...allowed].sort()), `the workflows must be exactly ${allowed.join(', ')} (found ${Object.keys(workflows).join(', ')})`);

  for (const [name, raw] of Object.entries(workflows)) {
    const text = code(raw);
    // The ci.yml rules of guard.test.mjs, for every workflow.
    for (const [, ref, rest] of text.matchAll(/^[ \t]*-?[ \t]*uses:[ \t]*(\S+)(.*)$/gm)) {
      need(/@[0-9a-f]{40}$/.test(ref) && /#\s*v\d/.test(rest), `${name}: ${ref} must be pinned to a commit SHA with a "# vX.Y.Z" comment`);
    }
    // The one exception (INF-03, release.test.mjs pins where it lives): ci.yml's release-image job asks for an OIDC token.
    const writes = text.split('\n').filter((line) => /:\s*write\b/.test(line));
    need(/^permissions:\n {2}contents: read\n/m.test(raw) && (writes.length === 0 || (['ci.yml', 'staging-frontend.yml'].includes(name) && JSON.stringify(writes) === JSON.stringify(['      id-token: write']))), `${name}: permissions must be read-only (only image release and staging frontend may ask for id-token: write)`);
    need(!/pull_request_target/.test(text) && !/secrets\./.test(text), `${name}: no pull_request_target and no repository secrets`);
    // A job that may request an AWS-assumable OIDC token runs no package manager: an install or build script there could mint the token itself.
    for (const job of jobsOf(text).filter((j) => /^\s+id-token:\s*write\b/m.test(j))) {
      need(!/\b(pnpm|npm|yarn)\s+(install|ci|i|add)\b|pnpm\/action-setup@/.test(job), `${name}: job "${job.split(':')[0].trim()}" holds id-token and must not install packages (build in a job without it, pass the artifact by digest)`);
    }
    // The repository is public: an AWS account id belongs in a repository variable, never in a workflow (PR #86).
    need(!/(?<![0-9A-Za-z])[0-9]{12}(?![0-9A-Za-z])/.test(text), `${name}: no 12-digit AWS account id in a workflow file (use a repository variable)`);
    // Container images by digest only: a tag can be re-pointed under a green check.
    for (const [, image] of text.matchAll(/^[ \t]*image:[ \t]*(\S+)/gm)) need(/@sha256:[0-9a-f]{64}$/.test(image), `${name}: image ${image} must be pinned by digest`);
    // Python packages only with hashes, and only from the hashed file.
    for (const [line] of text.matchAll(/^.*\bpip install\b.*$/gm)) {
      need(/pip install --require-hashes -r \.github\/ci\/requirements\.txt\s*$/.test(line), `${name}: "${line.trim()}" must be exactly "pip install --require-hashes -r .github/ci/requirements.txt"`);
    }
    // Toolchains and scanners at exact versions.
    for (const [, version] of text.matchAll(/^[ \t]*go-version:[ \t]*(\S+)/gm)) need(/^'?\d+\.\d+\.\d+'?$/.test(version), `${name}: go-version ${version} must be an exact release`);
    for (const block of text.split(/\n(?=\s*- )/).filter((b) => /uses:\s*aquasecurity\/trivy-action@/.test(b))) {
      need(/^\s*version:[ \t]*v\d+\.\d+\.\d+[ \t]*(#.*)?$/m.test(block), `${name}: trivy-action must pin the Trivy binary with "version: vX.Y.Z"`);
    }
  }

  // All PostgreSQL service images are the same digest, so the tiers test one server.
  const postgres = new Set(Object.values(workflows).flatMap((t) => [...code(t).matchAll(/^[ \t]*image:[ \t]*(postgres:\S+)/gm)].map((m) => m[1])));
  need(postgres.size === 1, `every PostgreSQL service must use one pinned image (found ${[...postgres].join(', ') || 'none'})`);

  // The hashed requirements: generated from requirements.in, every package pinned and hashed.
  need(/^moto\[server\]==\d+\.\d+\.\d+$/m.test(requirementsIn), 'requirements.in must pin the S3 emulator exactly');
  need(/uv pip compile requirements\.in --generate-hashes/.test(requirementsTxt), 'requirements.txt must be generated from requirements.in with hashes');
  const packages = requirementsTxt.split(/\n(?=[a-z0-9])/i).filter((b) => /^[a-z0-9]/i.test(b));
  need(packages.length >= 10, `requirements.txt must list the whole dependency tree (found ${packages.length} packages)`);
  for (const p of packages) need(/^[a-z0-9._[\]-]+==[^\s\\]+ \\\n\s+--hash=sha256:[0-9a-f]{64}/i.test(p), `requirements.txt: ${p.split('\n')[0]} must be pinned with == and hashed`);
  // Dependabot writes the emulator with its extra (moto[server]==), uv without it (moto==): either is the same pinned, hashed package.
  need(packages.some((p) => /^moto(?:\[server\])?==/.test(p)), 'requirements.txt must contain moto');

  // Dependabot keeps the image base layers current (the workflow service images are not covered by any ecosystem: see rescan.yml).
  need(/package-ecosystem: docker\n\s+directory: \/infrastructure\/docker\n/.test(dependabot), 'Dependabot must watch the Dockerfiles in infrastructure/docker');

  // The weekly rescan: advisory (never a merge gate), on a schedule, and it fails loudly.
  const rescan = code(workflows['rescan.yml'] ?? '');
  need(/^on:\n {2}schedule:\n {4}- cron: '[^']+'[^\n]*\n {2}workflow_dispatch:\n(?! )/m.test(rescan), 'rescan.yml must run only on its schedule and by hand (never on push or pull_request, so it cannot gate a merge)');
  need(/trivy(-action)?/.test(rescan) && /exit-code: '1'/.test(rescan) && /severity: CRITICAL,HIGH/.test(rescan), 'rescan.yml must fail on a CRITICAL or HIGH finding in a fresh image');
  need(/pnpm audit --prod --audit-level high/.test(rescan), 'rescan.yml must audit the production dependencies');
  need(/timeout-minutes: \d+/.test(rescan), 'rescan.yml must have a time limit');

  // The nightly browser suite on PostgreSQL: advisory like the rescan, and it must really run the suite on a database it built.
  const storage = code(workflows['e2e-storage.yml'] ?? '');
  need(/^on:\n {2}schedule:\n {4}- cron: '[^']+'[^\n]*\n {2}workflow_dispatch:\n(?! )/m.test(storage), 'e2e-storage.yml must run only on its schedule and by hand (never on push or pull_request, so it cannot gate a merge)');
  need(/timeout-minutes: \d+/.test(storage), 'e2e-storage.yml must have a time limit');
  need(/^concurrency:\n {2}group: e2e-storage\n {2}cancel-in-progress: false\n/m.test(storage), 'e2e-storage.yml must run one at a time and never cancel a run in progress (the emulator and browser ports are fixed)');
  need(/^\s*run: pnpm --filter @telesphoros\/frontend e2e:storage\s*$/m.test(storage), 'e2e-storage.yml must run the e2e:storage suite');
  need(/^\s*run: pnpm --filter @telesphoros\/backend test:decision-browser\s*$/m.test(storage), 'e2e-storage.yml must run the patient-decisions browser suite: no other workflow does');
  need(/scripts\/e2e-storage\/provision\.sh/.test(storage), 'e2e-storage.yml must build its database with scripts/e2e-storage/provision.sh');
  need(!/continue-on-error/.test(storage), 'e2e-storage.yml must not hide a failure with continue-on-error');
  return problems;
}

test('every workflow meets the supply-chain rules (and the scan found the files: a floor, so an empty read cannot pass)', () => {
  assert.ok(Object.keys(real.workflows).length >= 1 && real.requirementsTxt.length > 1000);
  assert.deepEqual(supplyChainProblems(real), []);
});

test('the supply-chain rules report each way the files could be weakened (controls)', () => {
  const ci = real.workflows['ci.yml'];
  const rescan = real.workflows['rescan.yml'] ?? '';
  const storageYml = real.workflows['e2e-storage.yml'] ?? '';
  const pg = /image: (postgres:16@sha256:[0-9a-f]{64})/.exec(ci)?.[1] ?? 'postgres:16@sha256:missing';
  const frontend = real.workflows['staging-frontend.yml'] ?? '';
  const weakened = [
    ['an unreviewed workflow', { workflows: { ...real.workflows, 'debug.yml': 'name: x\npermissions:\n  contents: read\n' } }],
    ['the diagnostic workflow restored', { workflows: { ...real.workflows, 'fixture-phase-capture.yml': 'name: x\npermissions:\n  contents: read\n' } }],
    ['a service image by tag', { workflows: { ...real.workflows, 'ci.yml': ci.replace(`image: ${pg}`, 'image: postgres:16') } }],
    ['two different PostgreSQL digests', { workflows: { ...real.workflows, 'ci.yml': ci.replace(`image: ${pg}`, `image: postgres:16@sha256:${'0'.repeat(64)}`) } }],
    ['pip without hashes', { workflows: { ...real.workflows, 'ci.yml': ci.replace('pip install --require-hashes -r .github/ci/requirements.txt', 'pip install -r .github/ci/requirements.txt') } }],
    ['pip installs a loose package', { workflows: { ...real.workflows, 'ci.yml': ci.replace('pip install --require-hashes -r .github/ci/requirements.txt', 'pip install --require-hashes -r .github/ci/requirements.txt moto') } }],
    ['Go follows "stable"', { workflows: { ...real.workflows, 'ci.yml': ci.replace(/go-version: '\d+\.\d+\.\d+'/, 'go-version: stable') } }],
    ['Trivy follows the action default', { workflows: { ...real.workflows, 'ci.yml': ci.replace(/\n\s+version: v\d+\.\d+\.\d+[^\n]*(?=\n)/, '') } }],
    ['the rescan runs on pull requests (a merge gate)', { workflows: { ...real.workflows, 'rescan.yml': rescan.replace('  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request:\n') } }],
    ['the rescan no longer audits packages', { workflows: { ...real.workflows, 'rescan.yml': rescan.replace('pnpm audit --prod --audit-level high', 'pnpm audit --prod --audit-level critical') } }],
    ['the rescan never fails', { workflows: { ...real.workflows, 'rescan.yml': rescan.replace("exit-code: '1'", "exit-code: '0'") } }],
    ['the rescan action by tag', { workflows: { ...real.workflows, 'rescan.yml': rescan.replace(/actions\/checkout@[0-9a-f]{40}/, 'actions/checkout@v7') } }],
    ['the nightly browser suite runs on pull requests (a merge gate)', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request:\n') } }],
    ['the nightly browser suite no longer runs the suite', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('e2e:storage\n', 'e2e\n') } }],
    ['the nightly browser suite drops the patient decisions', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('test:decision-browser\n', 'test\n') } }],
    ['the nightly browser suite hides its failure', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('    timeout-minutes: 30\n', '    timeout-minutes: 30\n    continue-on-error: true\n') } }],
    ['the nightly browser suite has no time limit', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('    timeout-minutes: 30\n', '') } }],
    ['the nightly browser suite may be cancelled by the next run', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('cancel-in-progress: false', 'cancel-in-progress: true') } }],
    ['the nightly browser suite builds no database', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('scripts/e2e-storage/provision.sh', 'true') } }],
    ['the nightly browser suite may write', { workflows: { ...real.workflows, 'e2e-storage.yml': storageYml.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: read\n  issues: write\n') } }],
    ['the rescan may write', { workflows: { ...real.workflows, 'rescan.yml': rescan.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: read\n  issues: write\n') } }],
    ['a package without a hash', { requirementsTxt: real.requirementsTxt.replace(/(\nmoto(?:\[server\])?==[^\n]+) \\\n(\s+--hash=sha256:[0-9a-f]{64} \\\n)+/, '$1\n') }],
    ['a package by range', { requirementsTxt: real.requirementsTxt.replace(/\nmoto(\[server\])?==/, '\nmoto$1>=') }],
    ['a hand-edited requirements file', { requirementsTxt: real.requirementsTxt.replace('uv pip compile requirements.in --generate-hashes', 'pip freeze') }],
    ['the emulator by range', { requirementsIn: real.requirementsIn.replace(/moto\[server\]==/, 'moto[server]>=') }],
    ['the OIDC job installs packages', { workflows: { ...real.workflows, 'staging-frontend.yml': frontend.replace('      - name: The downloaded bundle is the one build packed\n', '      - run: pnpm install --frozen-lockfile\n      - name: The downloaded bundle is the one build packed\n') } }],
    ['the OIDC job sets up pnpm', { workflows: { ...real.workflows, 'staging-frontend.yml': frontend.replace('      - name: The downloaded bundle is the one build packed\n', '      - uses: pnpm/action-setup@ea17c68df8912ef543352723c149a84f56e3d413 # v6.1.0\n      - name: The downloaded bundle is the one build packed\n') } }],
    ['an account id in a workflow', { workflows: { ...real.workflows, 'staging-frontend.yml': frontend.replace('allowed-account-ids: ${{ vars.STAGING_FRONTEND_ACCOUNT_ID }}', "allowed-account-ids: '123456789012'") } }],
    // A repository built on this one names its own workflows; each control holds whether or not this checkout has such a list.
    ['a private list naming a workflow listed here', { privateWorkflows: '{"workflows":["ci.yml"]}' }],
    ['a private list naming a workflow that is not there', { privateWorkflows: JSON.stringify({ workflows: [...privateWorkflowNames(real.privateWorkflows).names, 'never-here.yml'] }) }],
    ['a private list of another shape', { privateWorkflows: '{"workflows":"never-here.yml"}' }],
    ['a private list that is not JSON', { privateWorkflows: 'never-here.yml' }],
    ['a private workflow that uses a repository secret', {
      privateWorkflows: JSON.stringify({ workflows: [...privateWorkflowNames(real.privateWorkflows).names, 'never-here.yml'] }),
      workflows: { ...real.workflows, 'never-here.yml': rescan.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: read\nenv:\n  TOKEN: ${{ secrets.X }}\n') },
    }],
    // Each of these two is the only problem in its copy: the workflow exists and meets every rule.
    ['a private list naming one workflow twice', {
      privateWorkflows: JSON.stringify({ workflows: [...privateWorkflowNames(real.privateWorkflows).names, 'never-here.yml', 'never-here.yml'] }),
      workflows: { ...real.workflows, 'never-here.yml': rescan },
    }],
    ['a private list naming a file that is not a plain workflow name', {
      privateWorkflows: JSON.stringify({ workflows: [...privateWorkflowNames(real.privateWorkflows).names, 'Never-Here.yml'] }),
      workflows: { ...real.workflows, 'Never-Here.yml': rescan },
    }],
    ['Dependabot stops watching the Dockerfiles',{ dependabot: real.dependabot.replace(/  - package-ecosystem: docker\n/, '  - package-ecosystem: dockerx\n') }],
  ];
  for (const [name, change] of weakened) {
    const copy = { ...real, ...change };
    assert.ok(Object.keys(change).every((k) => JSON.stringify(copy[k]) !== JSON.stringify(real[k])), `the control for "${name}" must change the real text (it does not: fix the control)`);
    assert.ok(supplyChainProblems(copy).length > 0, `a weakened copy must be reported: ${name}`);
  }
});

test('a workflow named in a private list is allowed, and meets every rule like any other', () => {
  const rescan = real.workflows['rescan.yml'] ?? '';
  const names = [...privateWorkflowNames(real.privateWorkflows).names, 'never-here.yml'];
  const listed = { ...real, privateWorkflows: JSON.stringify({ workflows: names }), workflows: { ...real.workflows, 'never-here.yml': rescan } };
  assert.ok(rescan.length > 100);
  assert.deepEqual(supplyChainProblems(listed), []);
  // This repository has no list, so its workflows are exactly WORKFLOWS (a repository built on it has its own list and workflows).
  assert.deepEqual(privateWorkflowNames(null), { names: [], problems: [] });
});
