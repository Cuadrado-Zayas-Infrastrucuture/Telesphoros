// Tests for scripts/staging/release/release.sh (verify, frontend, state-backup) (spec 027, PR 3b). Imported by infrastructure/terraform/guard.test.mjs.
// The scripts run for real against stand-ins: `aws`, `curl`, `terraform`, `pnpm` and `hdiutil` that answer from files and STUB_* variables,
// a publish-frontend.sh in the build worktree that records how it was called, and the real check-medication-fence-rollout.mjs judging an
// observation built in the shape of its own fixtures. What this cannot prove: that AWS, CloudFront and hdiutil answer this way (the first
// release through these scripts is that check), or that the frontend builds.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { createHash } from 'node:crypto';
import { HELP_ENV, mlDsaPem, signerKeysValue, signerKeysValueBoth, signerPem } from './fence-plan.fixtures.mjs';

const here = new URL('.', import.meta.url).pathname;
const box = mkdtempSync(join(tmpdir(), 'release-after-'));
after(() => rmSync(box, { recursive: true, force: true }));

const ACCOUNT = '111122223333';
const PREFIX = `arn:aws:ecs:us-east-2:${ACCOUNT}:`;
const REPO_URL = `${ACCOUNT}.dkr.ecr.us-east-2.amazonaws.com/telesphoros-staging-api`;
const OLD = `${REPO_URL}@sha256:${'a'.repeat(64)}`;
const NEW = `${REPO_URL}@sha256:${'c'.repeat(64)}`;
const TD = `${PREFIX}task-definition/telesphoros-staging-api:12`;
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
// The knowledge signers' KMS keys (033-23 H1), invented: what `terraform output -json knowledge_signer_key_arns` and `aws kms get-public-key` answer.
const KEY_JAN = `arn:aws:kms:us-east-2:${ACCOUNT}:key/11111111-1111-4111-8111-111111111111`;
const KEY_KEVIN = `arn:aws:kms:us-east-2:${ACCOUNT}:key/22222222-2222-4222-8222-222222222222`;
// Their ML-DSA-65 keys (post-quantum plan, slice B) are found by alias: `aws kms list-aliases` lists only the P-256 aliases unless STUB_ML_ALIASES says.
const ALIAS = (id) => `alias/telesphoros-staging-knowledge-signer-${id}`;
const der = (pem) => pem.split('\n').filter((line) => line && !line.startsWith('-----')).join('');

const stubDir = join(box, 'stub');
mkdirSync(stubDir);
const bin = join(box, 'bin');
mkdirSync(bin);
const stub = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\necho "$*" >> "$STUB/${name}.log"\n${body}\n`); chmodSync(join(bin, name), 0o755); };
// No Terraform runs on this machine as far as these scripts can tell; the check itself is tested in scripts/staging/terraform-running.test.mjs.
stub('pgrep', 'exit 1');
stub('aws', `case "$*" in
  *"--query Account"*) echo "${ACCOUNT}" ;;
  *describe-services*"services[0].taskDefinition"*) echo "${TD}" ;;
  *describe-services*"--output json"*) cat "$STUB/services.json" ;;
  *describe-services*) echo "svc \${STUB_SERVICE:-1 COMPLETED 2 2}" ;;
  *list-tasks*RUNNING*"--output json"*) cat "$STUB/running.json" ;;
  *list-tasks*STOPPED*) cat "$STUB/stopped.json" ;;
  *list-tasks*) case "\${STUB_LIST_TASKS:-}" in fail) echo "throttled" >&2; exit 255 ;; none) ;; *) echo "${PREFIX}task/telesphoros-staging-api/1" ;; esac ;;
  *describe-tasks*"--output json"*) cat "$STUB/tasks.json" ;;
  *describe-tasks*) echo "\${STUB_TASK_TD:-${TD}}" ;;
  *describe-task-definition*"--output json"*) cat "$STUB/taskdef.json" ;;
  *"describe-task-definition --task-definition ${PREFIX}task-definition/telesphoros-staging-api:11 "*) echo "${OLD}" ;;
  *describe-task-definition*) echo "${NEW}" ;;
  *describe-alarms*"--state-value ALARM"*) echo "\${STUB_INALARM-}" ;;
  *describe-alarms*) echo 36 ;;
  *filter-log-events*) [ -n "\${STUB_NO_LEDGER:-}" ] && echo '[]' || echo '["{\\"event\\":\\"ledger-full-check-completed\\",\\"tenantsChecked\\":1}"]' ;;
  *"kms get-public-key --key-id ${KEY_JAN} "*) [ "\${STUB_KMS:-}" = fail ] && exit 254; echo "${der(signerPem('A'))}" ;;
  *"kms get-public-key --key-id ${KEY_KEVIN} "*) [ "\${STUB_KMS:-}" = fail ] && exit 254; echo "${der(signerPem('B'))}" ;;
  *"kms list-aliases "*) case "\${STUB_ML_ALIASES:-}" in fail) exit 254 ;; both) echo '${JSON.stringify([ALIAS('jan'), `${ALIAS('jan')}-ml-dsa`, ALIAS('kevin'), `${ALIAS('kevin')}-ml-dsa`])}' ;; *) echo '${JSON.stringify([ALIAS('jan'), ALIAS('kevin')])}' ;; esac ;;
  *"kms get-public-key --key-id ${ALIAS('jan')}-ml-dsa "*) echo "${der(mlDsaPem('a'))}" ;;
  *"kms get-public-key --key-id ${ALIAS('kevin')}-ml-dsa "*) echo "${der(mlDsaPem('b'))}" ;;
  *"iam list-attached-role-policies --role-name telesphoros-staging-api-task "*) case "\${STUB_HELP_POLICY:-}" in fail) exit 254 ;; on) echo '["telesphoros-staging-app-runtime","telesphoros-staging-api-help-model"]' ;; *) echo '["telesphoros-staging-app-runtime"]' ;; esac ;;
  *) echo "unexpected aws $*" >&2; exit 99 ;;
esac`);
stub('curl', `case "$*" in
  *"/api/v1/"*) printf '%s' "\${STUB_HTTP:-200}" ;;
  *) echo '<script type="module" src="/assets/index-Ab12_c.js"></script>' ;;
esac`);
stub('terraform', `case "$*" in
  version) echo "Terraform v1.16.5"; sleep 0.1; echo "on darwin_arm64" ;;
  *"output -raw api_cluster_name"*) printf telesphoros-staging-api ;;
  *"output -raw api_log_group"*) printf /ecs/telesphoros-staging-api ;;
  *"output -raw web_bucket"*) printf telesphoros-staging-web ;;
  *"output -raw cognito_issuer"*) printf https://cognito-idp.us-east-2.amazonaws.com/us-east-2_example ;;
  *"output -raw cognito_app_client_id"*) printf exampleclientid ;;
  *"output -raw cognito_sign_in_domain"*) printf https://auth.example.test ;;
  *"output -raw web_distribution_id"*) printf E1EXAMPLE ;;
  *"output -json knowledge_signer_key_arns"*) [ "\${STUB_KEY_ARNS:-}" = none ] && echo '{}' || echo '${JSON.stringify({ jan: KEY_JAN, kevin: KEY_KEVIN })}' ;;
  *"state show"*) printf '  arn  = "${TD}"\\n  family = "telesphoros-staging-api"\\n' ;;
  *"state list"*) cat "$STUB/state-list" ;;
  *"state pull"*) n=$(cat "$STUB/pulls" 2>/dev/null || echo 0); echo $((n + 1)) > "$STUB/pulls"; if [ "$n" -ge 1 ] && [ -e "$STUB/state-later" ]; then cat "$STUB/state-later"; else cat "$STUB/state"; fi ;;
  *) echo "unexpected terraform $*" >&2; exit 99 ;;
esac`);
stub('pnpm', `case "$*" in --version) echo "\${STUB_PNPM:-10.28.0}" ;; install*) ;; *) exit 99 ;; esac`);
// hdiutil: an image's files live beside it in IMAGE.content; attach copies them to the mount point, detach moves them back and empties it.
stub('hdiutil', `case "$1" in
  create) for a in "$@"; do last="$a"; done; echo "encrypted image" > "$last"; rm -rf "$last.content"; mkdir "$last.content" ;;
  attach) img="$2"; mnt=""; prev=""; for a in "$@"; do [ "$prev" = -mountpoint ] && mnt="$a"; prev="$a"; done
    cp -R "$img.content/." "$mnt/"; echo "$img" > "$STUB/attached" ;;
  detach) img=$(cat "$STUB/attached"); rm -rf "$img.content"; mkdir "$img.content"; cp -R "$2/." "$img.content/"; rm -rf "\${2:?}"/* ;;
  isencrypted) echo "encrypted: YES" ;;
esac`);

const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const put = (root, path, text, mode) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); if (mode) chmodSync(join(root, path), mode); };
const clone = join(box, 'telesphoros');
mkdirSync(clone);
git(clone, 'init', '-q', '-b', 'main');
put(clone, '.nvmrc', `${process.version.slice(1)}\n`);
put(clone, 'package.json', JSON.stringify({ packageManager: 'pnpm@10.28.0' }));
put(clone, 'infrastructure/terraform/main.tf', '');
put(clone, 'docs/ops/staging-expected.json', JSON.stringify({ alarms: 36, newestMigration: '0070' }));
put(clone, 'scripts/staging/publish-frontend.sh', '#!/usr/bin/env bash\necho "publish-frontend $* api=$VITE_API_BASE_URL bucket=$WEB_BUCKET" >> "$STUB/publish.log"\nexit "${STUB_PUBLISH_EXIT:-0}"\n', 0o755);
git(clone, 'add', '.');
git(clone, 'commit', '-q', '-m', 'release');
const COMMIT = git(clone, 'rev-parse', 'HEAD');
git(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
const W = `${clone}-release-${COMMIT.slice(0, 8)}`;
git(clone, 'worktree', 'add', '-q', '--detach', W, COMMIT);

const priv = join(box, 'private');
const staging = join(priv, 'staging');
const rel = join(priv, 'releases', COMMIT);
mkdirSync(join(staging, 'claim'), { recursive: true });
mkdirSync(rel, { recursive: true });
mkdirSync(join(priv, 'maindata'));
const stackEnv = (extra = []) => writeFileSync(join(staging, 'stack.env'), [`STAGING_ACCOUNT_ID=${ACCOUNT}`, `BACKEND_CLONE=${clone}`,
  `TERRAFORM=${join(bin, 'terraform')}`, `TF_DATA_DIR=${join(priv, 'maindata')}`, 'API_BASE_URL=https://api.example.test', 'APP_URL=https://app.example.test', ...extra].join('\n'));
stackEnv();
writeFileSync(join(staging, 'claim/owner.json'), JSON.stringify({ owner: 'session-a', reason: 'release', started: '2026-11-06T00:00:00Z' }));
const current = join(staging, 'current.tfvars');
const BASE = `api_image = "${NEW}"\napi_migrate_image = "${NEW}"\n`;
const setCurrent = (text, copyTo) => {
  writeFileSync(current, text);
  writeFileSync(`${current}.sha256`, `${sha(current)}\n`);
  if (copyTo) writeFileSync(copyTo, text);
};
const ON = `${BASE}synthetic_assessment_enabled = true\n`;
const OFF = `${BASE}synthetic_assessment_enabled = false\n`;
setCurrent(ON, join(rel, 'release.tfvars'));
writeFileSync(join(rel, 'new_image.txt'), `${NEW}\n`);
writeFileSync(join(rel, 'i-apply.txt'), '== apply exit status: 0\n');
writeFileSync(join(rel, 'i.tfplan'), 'plan');

// The observation, in the shape of check-medication-fence-rollout.test.mjs's own snapshot, on NEW.
const CLUSTER = `${PREFIX}cluster/telesphoros-staging-api`;
const SERVICE = `${PREFIX}service/telesphoros-staging-api/telesphoros-staging-api`;
const taskArn = (n) => `${PREFIX}task/telesphoros-staging-api/${String(n).padStart(32, '0')}`;
const SETTINGS = [{ name: 'SYNTHETIC_ASSESSMENT', value: 'enabled' }, { name: 'SYNTHETIC_KNOWLEDGE_DIR', value: '/app/synthetic-knowledge' }];
const observe = ({ writes = 'disabled', assessment = true, keys = null, help = null } = {}) => {
  const j = (n, v) => writeFileSync(join(stubDir, n), JSON.stringify(v));
  j('services.json', { failures: [], services: [{ serviceArn: SERVICE, clusterArn: CLUSTER, serviceName: 'telesphoros-staging-api', status: 'ACTIVE',
    taskDefinition: TD, desiredCount: 2, runningCount: 2, pendingCount: 0,
    deployments: [{ status: 'PRIMARY', rolloutState: 'COMPLETED', taskDefinition: TD, desiredCount: 2, runningCount: 2, pendingCount: 0 }] }] });
  j('running.json', { taskArns: [taskArn(1), taskArn(2)] });
  j('stopped.json', { taskArns: [] });
  j('tasks.json', { failures: [], tasks: [1, 2].map((n) => ({ taskArn: taskArn(n), clusterArn: CLUSTER, group: 'service:telesphoros-staging-api',
    taskDefinitionArn: TD, lastStatus: 'RUNNING', desiredStatus: 'RUNNING', healthStatus: 'HEALTHY',
    containers: [{ name: 'api', image: NEW, imageDigest: `sha256:${'c'.repeat(64)}`, lastStatus: 'RUNNING', healthStatus: 'HEALTHY' }],
    overrides: { containerOverrides: [{ name: 'api' }] } })) });
  j('taskdef.json', { taskDefinition: { taskDefinitionArn: TD, status: 'ACTIVE', containerDefinitions: [{ name: 'api', image: NEW,
    environment: [{ name: 'MEDICATION_WRITES', value: writes }, ...(assessment ? SETTINGS : []), ...(keys === null ? [] : [{ name: 'KNOWLEDGE_SIGNER_KEYS', value: keys }]), ...(help ?? [])],
    secrets: [], environmentFiles: [] }] } });
};
observe();

const run = (script, args, env = {}) => spawnSync('bash', [join(here, script), ...args], {
  encoding: 'utf8',
  env: { PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`, HOME: box, PRIVATE_DIR: priv, TMPDIR: box, STUB: stubDir,
    CLAIM_OWNER: 'session-a', PUBLISH_SETTLE: '0', ...env },
});
const out = (r) => r.stdout + r.stderr;
const ok = join(rel, 'verify-ok.txt');

test('verify: what it follows comes first, and an open fence is never verified', () => {
  assert.match(out(run('release.sh', ['verify', 'IMAGE'])), /full 40-character commit id/);
  assert.match(out(run('release.sh', ['verify', 'FENCE-OPEN', COMMIT, 'open-1'])), /checks a closed medication fence only/);
  assert.match(out(run('release.sh', ['verify', 'ASSESSMENT-ON', COMMIT, '../x'])), /operation id must be/);
  stackEnv(['API_BASE_URL=http://api.example.test']);
  assert.match(out(run('release.sh', ['verify', 'IMAGE', COMMIT])), /API_BASE_URL in stack\.env is not https/);
  stackEnv();
  writeFileSync(join(rel, 'i-apply.txt'), '== apply exit status: 1\n');
  assert.match(out(run('release.sh', ['verify', 'IMAGE', COMMIT])), /IMAGE apply has not finished with exit 0/);
  writeFileSync(join(rel, 'i-apply.txt'), '== apply exit status: 0\n');
  setCurrent(OFF);
  assert.match(out(run('release.sh', ['verify', 'IMAGE', COMMIT])), /current\.tfvars is not this apply's var file/);
  setCurrent(`${ON}medication_writes_enabled = true\n`, join(rel, 'release.tfvars'));
  assert.match(out(run('release.sh', ['verify', 'IMAGE', COMMIT])), /opens medication writes/);
  setCurrent(ON, join(rel, 'release.tfvars'));
  assert.ok(!existsSync(ok));
});

test('verify: each failed check fails the run and writes nothing', () => {
  for (const [env, shows, change] of [
    [{ STUB_HTTP: '503' }, /\/api\/v1\/ready returned 503/],
    [{ STUB_INALARM: 'telesphoros-staging-api-5xx' }, /in ALARM: telesphoros-staging-api-5xx/],
    [{ STUB_NO_LEDGER: '1' }, /no ledger-full-check-completed line/],
    [{ STUB_LIST_TASKS: 'fail' }, /cannot list the running tasks of telesphoros-staging-api/],
    [{ STUB_LIST_TASKS: 'none' }, /no running task listed for telesphoros-staging-api/],
    [{ STUB_SERVICE: '2 IN_PROGRESS 1 2' }, /telesphoros-staging-api is not steady/],
    [{ STUB_TASK_TD: `${PREFIX}task-definition/telesphoros-staging-api:11` }, /runs sha256:a{64}, not sha256:c{64}/],
    [{}, /fence checker holds/, () => observe({ writes: 'enabled' })],
    [{}, /SYNTHETIC_ASSESSMENT is not exactly enabled/, () => observe({ assessment: false })],
  ]) {
    if (change) change();
    const r = run('release.sh', ['verify', 'IMAGE', COMMIT], env);
    assert.equal(r.status, 1, JSON.stringify(env) + out(r));
    assert.match(out(r), shows);
    assert.match(r.stdout, /SOME CHECKS FAILED/);
    assert.ok(!existsSync(ok));
    observe();
  }
});

test('verify: IMAGE passes and records the current.tfvars it verified; ASSESSMENT-OFF expects the settings gone', () => {
  const r = run('release.sh', ['verify', 'IMAGE', COMMIT]);
  assert.equal(r.status, 0, out(r));
  assert.match(r.stdout, /checker: \{"status":"observed-disabled"/);
  assert.match(r.stdout, /alarms: 36 \(staging-expected\.json on origin\/main: 36\)/);
  const text = readFileSync(ok, 'utf8');
  assert.match(text, new RegExp(`^current ${sha(current)}$`, 'm'));
  assert.match(text, /^assessment present$/m);
  const op = join(rel, 'assessments/off-1');
  mkdirSync(op, { recursive: true });
  setCurrent(OFF, join(op, 'ad.tfvars'));
  writeFileSync(join(op, 'ad.tfplan'), 'plan');
  writeFileSync(join(op, 'ad-apply.txt'), '== apply exit status: 0\n');
  const still = run('release.sh', ['verify', 'ASSESSMENT-OFF', COMMIT, 'off-1']);
  assert.equal(still.status, 1);
  assert.match(out(still), /SYNTHETIC_ASSESSMENT is set, but current\.tfvars switches the assessment off/);
  observe({ assessment: false });
  const off = run('release.sh', ['verify', 'ASSESSMENT-OFF', COMMIT, 'off-1']);
  assert.equal(off.status, 0, out(off));
  assert.match(readFileSync(join(op, 'verify-ok.txt'), 'utf8'), /^assessment absent$/m);
  assert.match(out(run('release.sh', ['verify', 'IMAGE', COMMIT])), /a later apply changed it; verify that one/, 'the IMAGE apply is no longer what runs');
});

test('frontend: publishes only what release.sh verify passed for the current.tfvars that runs now, DRY first', () => {
  assert.match(out(run('release.sh', ['frontend', 'PUBLISH', COMMIT])), /no publish-dry\.ok: run DRY first/);
  setCurrent(ON);
  assert.match(
    out(run('release.sh', ['frontend', 'DRY', COMMIT])),
    /no verify-ok\.txt for the current\.tfvars that runs now/,
    'the ON verification was for a file that has since changed',
  );
  setCurrent(OFF);
  writeFileSync(join(rel, 'assessments/off-1/ad-apply.txt'), '== apply exit status: 0\n');
  assert.match(out(run('release.sh', ['frontend', 'DRY', COMMIT])), /newer than the last apply/, 'an apply after the verification');
  assert.equal(run('release.sh', ['verify', 'ASSESSMENT-OFF', COMMIT, 'off-1']).status, 0);
  stackEnv(['APP_URL=']);
  assert.match(out(run('release.sh', ['frontend', 'DRY', COMMIT])), /APP_URL in stack\.env is not https/);
  stackEnv();
  assert.match(out(run('release.sh', ['frontend', 'DRY', COMMIT], { STUB_PNPM: '9.0.0' })), /pnpm is not 10\.28\.0/);
  assert.match(out(run('release.sh', ['frontend', 'DRY', COMMIT], { STUB_HTTP: '503' })), /the API is not ready \(503\)/);
  assert.match(out(run('release.sh', ['frontend', 'DRY', COMMIT], { STUB_PUBLISH_EXIT: '1' })), /the dry run refused/);
  assert.ok(!existsSync(join(rel, 'publish-dry.ok')), 'a refused DRY run leaves nothing for PUBLISH');
  rmSync(join(stubDir, 'publish.log'), { force: true });
  const dry = run('release.sh', ['frontend', 'DRY', COMMIT]);
  assert.equal(dry.status, 0, out(dry));
  assert.match(dry.stdout, /verified: releases\/[0-9a-f]{40}\/assessments\/off-1\/verify-ok\.txt; the synthetic assessment is off/);
  assert.equal(readFileSync(join(stubDir, 'publish.log'), 'utf8'), 'publish-frontend  api=https://api.example.test bucket=telesphoros-staging-web\n', 'no assessment flag while it is off');
  writeFileSync(join(W, 'stray.txt'), '');
  assert.match(out(run('release.sh', ['frontend', 'PUBLISH', COMMIT])), /build worktree is not clean/);
  rmSync(join(W, 'stray.txt'));
  const published = run('release.sh', ['frontend', 'PUBLISH', COMMIT]);
  assert.equal(published.status, 0, out(published));
  assert.match(readFileSync(join(stubDir, 'publish.log'), 'utf8'), /^publish-frontend --yes api=/m);
  assert.match(readFileSync(join(rel, 'publish.txt'), 'utf8'), /live index after: assets\/index-Ab12_c\.js[\s\S]*PUBLISHED/);
  assert.match(out(run('release.sh', ['frontend', 'PUBLISH', COMMIT])), /publish\.txt exists: this frontend was already published/);
});

test('frontend: the assessment flag follows current.tfvars, and PUBLISH refuses a DRY run made against another current.tfvars', () => {
  rmSync(join(rel, 'publish.txt'));
  const op = join(rel, 'assessments/on-2');
  mkdirSync(op, { recursive: true });
  setCurrent(ON, join(op, 'ae.tfvars'));
  writeFileSync(join(op, 'ae.tfplan'), 'plan');
  writeFileSync(join(op, 'ae-apply.txt'), '== apply exit status: 0\n');
  assert.match(out(run('release.sh', ['frontend', 'PUBLISH', COMMIT])), /no verify-ok\.txt for the current\.tfvars/);
  observe();
  assert.equal(run('release.sh', ['verify', 'ASSESSMENT-ON', COMMIT, 'on-2']).status, 0);
  assert.match(out(run('release.sh', ['frontend', 'PUBLISH', COMMIT])), /the DRY run was made against another current\.tfvars: run DRY again/);
  rmSync(join(stubDir, 'publish.log'), { force: true });
  const dry = run('release.sh', ['frontend', 'DRY', COMMIT]);
  assert.equal(dry.status, 0, out(dry));
  assert.match(readFileSync(join(stubDir, 'publish.log'), 'utf8'), /^publish-frontend --with-synthetic-assessment api=/);
  assert.match(out(run('release.sh', ['frontend', 'DRY', COMMIT], { STUB_PUBLISH_EXIT: '1' })), /the dry run refused/);
  assert.match(out(run('release.sh', ['frontend', 'PUBLISH', COMMIT])), /no publish-dry\.ok: run DRY first/, 'a refused DRY run voids the one before it');
});

const STATE = (serial, extra = '') => JSON.stringify({ version: 4, serial, lineage: 'lineage-1', outputs: { db: { value: 'SENTINEL-SECRET' } }, resources: [{ a: 1 }, { b: 2 }], extra });
const backupReady = () => {
  writeFileSync(join(rel, 'm-apply.txt'), '== apply exit status: 0\n');
  writeFileSync(join(rel, 'i.tfplan.meta.json'), JSON.stringify({ serial: 42 }));
  writeFileSync(join(rel, 'i.plan.json'), JSON.stringify({ prior_state: { values: { root_module: { resources: [{}, {}, {}], child_modules: [{ resources: [{}] }] } } },
    resource_changes: [{ change: { actions: ['create'] } }, { change: { actions: ['delete', 'create'] } }, { change: { actions: ['update'] } }] }));
  writeFileSync(join(stubDir, 'state-list'), 'a\nb\nc\nd\ne\n');
  writeFileSync(join(stubDir, 'state'), STATE(47));
  rmSync(join(stubDir, 'state-later'), { force: true });
  rmSync(join(stubDir, 'pulls'), { force: true });
};
const dmg = () => join(priv, `tfstate-backup-${new Date().toLocaleDateString('en-CA')}-${COMMIT.slice(0, 8)}.dmg`);

test('state backup: the release finished, the count holds, a newer serial and the same live content, or it stops', () => {
  backupReady();
  assert.match(out(run('release.sh', ['state-backup', COMMIT])), /usage: release\.sh state-backup BACKUP COMMIT/);
  rmSync(join(rel, 'm-apply.txt'));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /MIGRATE and IMAGE apply logs of this release are missing/);
  backupReady();
  writeFileSync(join(rel, 'i.tfplan.meta.json'), '{}');
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /no state serial in the IMAGE plan's record/);
  backupReady();
  writeFileSync(join(stubDir, 'state-list'), 'a\nb\nc\nd\n');
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /expected 5 addresses, found 4: the state moved/);
  backupReady();
  writeFileSync(join(stubDir, 'state'), STATE(42));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /serial 42 is not newer than the 42 recorded with the IMAGE plan/);
  rmSync(dmg(), { force: true });
  backupReady();
  writeFileSync(join(stubDir, 'state-later'), STATE(47, 'changed'));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /same serial, but the content differs/);
  rmSync(dmg(), { force: true });
  mkdirSync(join(priv, '.state-backup.lock'));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /another run of this script holds/);
  rmSync(join(priv, '.state-backup.lock'), { recursive: true });
});

test('state backup: writes the image, prints counts and hashes but never the state; a second run the same day is refused', () => {
  backupReady();
  const r = run('release.sh', ['state-backup', 'BACKUP', COMMIT]);
  assert.equal(r.status, 0, out(r));
  assert.match(r.stdout, /live: 5 addresses; expected from the IMAGE plan: 5/);
  assert.match(r.stdout, /written: serial 47, lineage lineage-.*re-open ok[\s\S]*encrypted: YES/s);
  assert.ok(existsSync(dmg()));
  assert.ok(!out(r).includes('SENTINEL'), 'the state is never printed');
  assert.ok(!existsSync(join(priv, `mnt-tfstate-${new Date().toLocaleDateString('en-CA')}-${COMMIT.slice(0, 8)}`)), 'the mount point is gone');
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /already exists/);
});

const infraReady = () => {
  backupReady();
  rmSync(dmg(), { force: true });
  writeFileSync(join(rel, 'x-apply.txt'), '== apply exit status: 0\n');
  writeFileSync(join(rel, 'x.tfplan.meta.json'), JSON.stringify({ serial: 44 }));
  // 3 addresses before, 1 create, a data source read for the first time, and one already in the state read again: 5 after.
  writeFileSync(join(rel, 'x.plan.json'), JSON.stringify({ prior_state: { values: { root_module: { resources: [{ address: 'a' }, { address: 'data.b' }, { address: 'c' }] } } },
    resource_changes: [{ address: 'd', change: { actions: ['create'] } }, { address: 'data.e', change: { actions: ['read'] } }, { address: 'data.b', change: { actions: ['read'] } }] }));
};

test('state backup after an INFRA apply alone: its own log, record and plan, and a data source read for the first time counts', () => {
  infraReady();
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT, 'FLAG'])), /usage: release\.sh state-backup BACKUP COMMIT \[IMAGE\|INFRA\]/);
  rmSync(join(rel, 'x-apply.txt'));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT, 'INFRA'])), /the INFRA apply log of this release is missing or not clean/);
  writeFileSync(join(rel, 'x-apply.txt'), '== apply exit status: 3\n');
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT, 'INFRA'])), /the INFRA apply log of this release is missing or not clean/, 'a failed apply');
  infraReady();
  rmSync(join(rel, 'x.tfplan.meta.json'));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT, 'INFRA'])), /no state serial in the INFRA plan's record \(x\.tfplan\.meta\.json\)/);
  infraReady();
  writeFileSync(join(stubDir, 'state'), STATE(44));
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT, 'INFRA'])), /serial 44 is not newer than the 44 recorded with the INFRA plan/);
  infraReady();
  const imageLog = readFileSync(join(rel, 'i-apply.txt'), 'utf8');
  rmSync(join(rel, 'i-apply.txt'));
  const r = run('release.sh', ['state-backup', 'BACKUP', COMMIT, 'INFRA']);
  assert.equal(r.status, 0, out(r));
  assert.match(r.stdout, /live: 5 addresses; expected from the INFRA plan: 5/, 'the new data source counts, the one read again does not');
  assert.ok(existsSync(dmg()));
  assert.ok(!out(r).includes('SENTINEL'), 'the state is never printed');
  rmSync(dmg(), { force: true });
  assert.match(out(run('release.sh', ['state-backup', 'BACKUP', COMMIT])), /the MIGRATE and IMAGE apply logs of this release are missing/, 'IMAGE still needs both of its logs');
  writeFileSync(join(rel, 'i-apply.txt'), imageLog);
});

// The knowledge signers' public keys (033-23 H1): switched on, the API task must carry, for each signer Terraform names, exactly the public key KMS
// holds for that signer's key; switched off, none. Never a key printed.
test('verify: SIGNER-KEYS-ON passes only when each signer carries the key KMS holds; SIGNER-KEYS-OFF expects the keys gone', () => {
  stackEnv();
  const noKey = (r) => assert.ok(!out(r).includes('MFkwEwYH'), 'no public key is printed');
  const operation = (name, mode, text) => {
    const op = join(rel, 'signer-keys', name);
    mkdirSync(op, { recursive: true });
    const t = mode === 'SIGNER-KEYS-ON' ? 'ke' : 'kd';
    setCurrent(text, join(op, `${t}.tfvars`));
    writeFileSync(join(op, `${t}.tfplan`), 'plan');
    writeFileSync(join(op, `${t}-apply.txt`), '== apply exit status: 0\n');
    return op;
  };
  const on = operation('keys-1', 'SIGNER-KEYS-ON', `${OFF}knowledge_signer_keys_on_api = true\n`);
  for (const [why, keys, env, shows] of [
    ['no keys on the task', null, {}, /KNOWLEDGE_SIGNER_KEYS is not one map of signer id to public key/],
    ['keys that are not JSON', 'not json', {}, /KNOWLEDGE_SIGNER_KEYS is not one map of signer id to public key/],
    ['a signer missing', signerKeysValue(['jan']), {}, /the signers in KNOWLEDGE_SIGNER_KEYS are not the ones Terraform names/],
    ['a signer Terraform does not name', signerKeysValue(['jan', 'kevin', 'mallory']), {}, /the signers in KNOWLEDGE_SIGNER_KEYS are not the ones Terraform names/],
    ['another key for a signer', JSON.stringify({ jan: signerPem('A'), kevin: signerPem('Z') }), {}, /signer kevin: the API task does not carry the public key KMS holds/],
    ['the two keys swapped', JSON.stringify({ jan: signerPem('B'), kevin: signerPem('A') }), {}, /signer jan: the API task does not carry the public key KMS holds/],
    ['KMS cannot be read', signerKeysValue(), { STUB_KMS: 'fail' }, /cannot read the public key of signer jan from KMS/],
    ['Terraform names no signers', signerKeysValue(), { STUB_KEY_ARNS: 'none' }, /cannot read knowledge_signer_key_arns/],
  ]) {
    observe({ assessment: false, keys });
    const r = run('release.sh', ['verify', 'SIGNER-KEYS-ON', COMMIT, 'keys-1'], env);
    assert.equal(r.status, 1, `${why}: ${out(r)}`);
    assert.match(out(r), shows, why);
    assert.match(r.stdout, /SOME CHECKS FAILED/);
    assert.ok(!existsSync(join(on, 'verify-ok.txt')), why);
    noKey(r);
  }
  observe({ assessment: false, keys: signerKeysValue() });
  const good = run('release.sh', ['verify', 'SIGNER-KEYS-ON', COMMIT, 'keys-1']);
  assert.equal(good.status, 0, out(good)); noKey(good);
  assert.match(good.stdout, /== 7\. Knowledge signer public keys in the API task definition \(current\.tfvars: present\)/);
  assert.match(readFileSync(join(on, 'verify-ok.txt'), 'utf8'), /^signer keys present$/m);

  const off = operation('keys-off-1', 'SIGNER-KEYS-OFF', `${OFF}knowledge_signer_keys_on_api = false\n`);
  const still = run('release.sh', ['verify', 'SIGNER-KEYS-OFF', COMMIT, 'keys-off-1']);
  assert.equal(still.status, 1);
  assert.match(out(still), /KNOWLEDGE_SIGNER_KEYS is set, but current\.tfvars switches the signer keys off/); noKey(still);
  observe({ assessment: false });
  const kmsCalls = () => readFileSync(join(stubDir, 'aws.log'), 'utf8').split('\n').filter((l) => l.includes('kms get-public-key')).length;
  const before = kmsCalls();
  const gone = run('release.sh', ['verify', 'SIGNER-KEYS-OFF', COMMIT, 'keys-off-1']);
  assert.equal(gone.status, 0, out(gone));
  assert.match(readFileSync(join(off, 'verify-ok.txt'), 'utf8'), /^signer keys absent$/m);
  assert.equal(kmsCalls(), before, 'switched off, verify reads no key from KMS');
  observe();
});

// With knowledge_signer_ml_dsa on (post-quantum plan, slice B), each signer must carry exactly the two public keys KMS holds: the P-256 one and the
// ML-DSA-65 one. Never a key printed.
test('verify: with ML-DSA keys, SIGNER-KEYS-ON passes only when each signer carries both keys KMS holds', () => {
  stackEnv();
  const noKey = (r) => assert.ok(!out(r).includes('MFkwEwYH') && !out(r).includes('MIIHsjAL'), 'no public key is printed');
  const op = join(rel, 'signer-keys', 'keys-ml-1');
  mkdirSync(op, { recursive: true });
  setCurrent(`${OFF}knowledge_signer_keys_on_api = true\nknowledge_signer_ml_dsa = true\n`, join(op, 'ke.tfvars'));
  writeFileSync(join(op, 'ke.tfplan'), 'plan');
  writeFileSync(join(op, 'ke-apply.txt'), '== apply exit status: 0\n');
  const both = { STUB_ML_ALIASES: 'both' };
  const pair = (ecdsa, mlDsa) => ({ 'ecdsa-p256-sha256': ecdsa, 'ml-dsa-65': mlDsa });
  for (const [why, keys, env, shows] of [
    ['only the P-256 keys', signerKeysValue(), both, /signer jan: the API task does not carry exactly the keys Terraform made \(ecdsa-p256-sha256 and ml-dsa-65\)/],
    ['another ML-DSA key for a signer', JSON.stringify({ jan: pair(signerPem('A'), mlDsaPem('a')), kevin: pair(signerPem('B'), mlDsaPem('z')) }), both,
      /signer kevin: the API task does not carry the ML-DSA public key KMS holds/],
    ['the ML-DSA keys swapped', JSON.stringify({ jan: pair(signerPem('A'), mlDsaPem('b')), kevin: pair(signerPem('B'), mlDsaPem('a')) }), both,
      /signer jan: the API task does not carry the ML-DSA public key KMS holds/],
    ['another P-256 key beside the right ML-DSA key', JSON.stringify({ jan: pair(signerPem('Z'), mlDsaPem('a')), kevin: pair(signerPem('B'), mlDsaPem('b')) }), both,
      /signer jan: the API task does not carry the public key KMS holds/],
    ['an algorithm Terraform did not make', JSON.stringify({ jan: { ...pair(signerPem('A'), mlDsaPem('a')), 'rsa-sha256': signerPem('C') }, kevin: pair(signerPem('B'), mlDsaPem('b')) }), both,
      /signer jan: the API task does not carry exactly the keys Terraform made/],
    ['ML-DSA keys on the task that Terraform did not make', signerKeysValueBoth(), {}, /signer jan: the API task does not carry exactly the keys Terraform made \(ecdsa-p256-sha256\)/],
    ['the KMS aliases cannot be listed', signerKeysValueBoth(), { STUB_ML_ALIASES: 'fail' }, /cannot list the KMS aliases/],
  ]) {
    observe({ assessment: false, keys });
    const r = run('release.sh', ['verify', 'SIGNER-KEYS-ON', COMMIT, 'keys-ml-1'], env);
    assert.equal(r.status, 1, `${why}: ${out(r)}`);
    assert.match(out(r), shows, why);
    assert.ok(!existsSync(join(op, 'verify-ok.txt')), why);
    noKey(r);
  }
  observe({ assessment: false, keys: signerKeysValueBoth() });
  const good = run('release.sh', ['verify', 'SIGNER-KEYS-ON', COMMIT, 'keys-ml-1'], both);
  assert.equal(good.status, 0, out(good)); noKey(good);
  assert.match(readFileSync(join(op, 'verify-ok.txt'), 'utf8'), /^signer keys present$/m);
  observe();
});

// Help's model (spec 053 C4d): switched on, the API task must carry exactly Help's seven settings and the API task role Help's one policy;
// switched off, neither. The settings come from fence-plan.mjs, the one list help-model.tf is checked against.
test('verify: HELP-ON passes only with every Help setting and the policy on the role; HELP-OFF expects both gone', () => {
  stackEnv();
  const operation = (name, mode, text) => {
    const op = join(rel, 'help-model', name);
    mkdirSync(op, { recursive: true });
    const t = mode === 'HELP-ON' ? 'he' : 'hd';
    setCurrent(text, join(op, `${t}.tfvars`));
    writeFileSync(join(op, `${t}.tfplan`), 'plan');
    writeFileSync(join(op, `${t}-apply.txt`), '== apply exit status: 0\n');
    return op;
  };
  const on = operation('on-1', 'HELP-ON', `${OFF}help_model_enabled = true\n`);
  const without = (name) => HELP_ENV.filter((e) => e.name !== name);
  for (const [why, help, env, shows] of [
    ['no settings on the task', null, { STUB_HELP_POLICY: 'on' }, /HELP_MODEL is not exactly the value help-model\.tf writes/],
    ['a cap missing', without('HELP_MODEL_FLEET_MONTHLY_CAP'), { STUB_HELP_POLICY: 'on' }, /HELP_MODEL_FLEET_MONTHLY_CAP is not exactly/],
    ['another model', [...without('HELP_MODEL_ID'), { name: 'HELP_MODEL_ID', value: 'us.anthropic.claude-opus-4-1-20250805-v1:0' }], { STUB_HELP_POLICY: 'on' }, /HELP_MODEL_ID is not exactly/],
    ['the policy not on the role', HELP_ENV, {}, /the API task role does not carry telesphoros-staging-api-help-model/],
    ['the role cannot be read', HELP_ENV, { STUB_HELP_POLICY: 'fail' }, /cannot list the policies attached to the API task role/],
  ]) {
    observe({ assessment: false, help });
    const r = run('release.sh', ['verify', 'HELP-ON', COMMIT, 'on-1'], env);
    assert.equal(r.status, 1, `${why}: ${out(r)}`);
    assert.match(out(r), shows, why);
    assert.match(r.stdout, /SOME CHECKS FAILED/);
    assert.ok(!existsSync(join(on, 'verify-ok.txt')), why);
  }
  observe({ assessment: false, help: HELP_ENV });
  const good = run('release.sh', ['verify', 'HELP-ON', COMMIT, 'on-1'], { STUB_HELP_POLICY: 'on' });
  assert.equal(good.status, 0, out(good));
  assert.match(good.stdout, /== 8\. Help's model settings in the API task definition, and Help's policy on the API task role \(current\.tfvars: present\)/);
  assert.match(readFileSync(join(on, 'verify-ok.txt'), 'utf8'), /^help model present$/m);
  assert.ok(!out(good).includes('anthropic.claude'), 'no setting value is printed');

  const off = operation('off-1', 'HELP-OFF', `${OFF}help_model_enabled = false\n`);
  const still = run('release.sh', ['verify', 'HELP-OFF', COMMIT, 'off-1'], { STUB_HELP_POLICY: 'on' });
  assert.equal(still.status, 1);
  assert.match(out(still), /HELP_MODEL is set, but current\.tfvars switches Help's model off/);
  assert.match(out(still), /the API task role still carries telesphoros-staging-api-help-model/);
  observe({ assessment: false });
  const policyLeft = run('release.sh', ['verify', 'HELP-OFF', COMMIT, 'off-1'], { STUB_HELP_POLICY: 'on' });
  assert.equal(policyLeft.status, 1, 'the settings gone but the policy still attached is not the way back');
  const gone = run('release.sh', ['verify', 'HELP-OFF', COMMIT, 'off-1']);
  assert.equal(gone.status, 0, out(gone));
  assert.match(readFileSync(join(off, 'verify-ok.txt'), 'utf8'), /^help model absent$/m);
  observe();
});
