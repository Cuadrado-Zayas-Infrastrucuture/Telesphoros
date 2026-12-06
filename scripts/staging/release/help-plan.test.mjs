// HELP-ON / HELP-OFF (spec 053 C4d): the plan shape release-check.mjs accepts for switching Help's model on in synthetic staging
// (help_model_enabled, infrastructure/terraform/help-model.tf), on the invented plans of fence-plan.fixtures.mjs. Imported by
// infrastructure/terraform/guard.test.mjs. The only one-flag family that also touches IAM: HELP-ON creates exactly one policy and its attachment
// to the API task role, HELP-OFF deletes them, and the policy's document is compared exactly, so a wider grant cannot pass as HELP-ON. Every
// refusal is shown on a plan that is otherwise good. This file names the clinical hold's switch only as plan text it compares
// (.github/ci/clinical-hold.test.mjs lists it).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { canonical } from './plan-drift.mjs';
import { HELP_ALLOWLIST, HELP_POLICY, HELP_SETTINGS, helpPolicyDocument } from './fence-plan.mjs';
import { fenceVars } from './fence-vars.mjs';
import { problems } from './release-check.mjs';
import { FENCE_IMAGE, HELP_ENV, assessmentPlan, fencePlan, helpPlan, providerReadBack } from './fence-plan.fixtures.mjs';

const ON = 'HELP-ON';
const OFF = 'HELP-OFF';
const td = (p) => p.resource_changes[0].change;
const svc = (p) => p.resource_changes[1].change;
const res = (p, address) => p.resource_changes.find((r) => r.address === address);
const policy = (p) => res(p, HELP_POLICY.policy).change;
const attachment = (p) => res(p, HELP_POLICY.attachment).change;
const edit = (p, side, change) => { const c = JSON.parse(td(p)[side].container_definitions); change(c[0]); td(p)[side].container_definitions = JSON.stringify(c); };
const setting = (c, name) => c.environment.find((e) => e.name === name);
const drop = (c, name) => { c.environment = c.environment.filter((e) => e.name !== name); };
/** Rewrites the planned policy document (HELP-ON's `after`). */
const grant = (p, change) => { const doc = JSON.parse(policy(p).after.policy); change(doc); policy(p).after.policy = JSON.stringify(doc); };
const check = (mode, plan, image = FENCE_IMAGE) => problems(mode, plan, FENCE_IMAGE, image);
const committed = JSON.parse(readFileSync(new URL('../../../apps/ai-service/evals/help/profile-allowlist.json', import.meta.url), 'utf8'));

test("the settings the checker expects are the pinned model, its region, the founder's committed entry, the caps, and the hold lifted", () => {
  assert.deepEqual(HELP_ENV, Object.entries(HELP_SETTINGS).map(([name, value]) => ({ name, value })));
  assert.equal(Object.keys(HELP_SETTINGS).length, 7);
  assert.equal(HELP_SETTINGS.HELP_MODEL, 'enabled');
  assert.equal(HELP_SETTINGS.HELP_MODEL_ID, committed.profileId, 'the model is the profile the founder recorded');
  assert.equal(HELP_SETTINGS.HELP_MODEL_REGION, 'us-east-2');
  assert.deepEqual(JSON.parse(HELP_SETTINGS.HELP_MODEL_PROFILE_ALLOWLIST), committed);
  assert.deepEqual(HELP_ALLOWLIST, committed);
  assert.equal(HELP_SETTINGS.HELP_MODEL_TENANT_DAILY_CAP, '50');
  assert.equal(HELP_SETTINGS.HELP_MODEL_FLEET_MONTHLY_CAP, '1000');
  assert.equal(HELP_SETTINGS.PGX_CLINICAL_HOLD_LIFTED, 'true', 'the same switch lifts the clinical hold (C4d-D1)');
});

test("the policy the checker expects allows only InvokeModel, on the profile and on its model only through it", () => {
  const doc = helpPolicyDocument('111122223333');
  const profile = 'arn:aws:bedrock:us-east-2:111122223333:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0';
  assert.deepEqual(doc.Statement.map((s) => s.Action), [['bedrock:InvokeModel'], ['bedrock:InvokeModel']]);
  assert.deepEqual(doc.Statement[0].Resource, [profile]);
  assert.deepEqual(doc.Statement[1].Resource, ['us-east-1', 'us-east-2', 'us-west-2'].map((r) => `arn:aws:bedrock:${r}::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0`));
  assert.deepEqual(doc.Statement[1].Condition, { StringEquals: { 'bedrock:InferenceProfileArn': [profile] } });
  assert.ok(!JSON.stringify(doc).includes('*'), 'no wildcard anywhere');
});

test('the help modes set only help_model_enabled and keep every other byte of the var file', () => {
  const source = 'api_image = "SYN-PRIVATE-IMAGE"\nsynthetic_assessment_enabled = true\n';
  assert.equal(fenceVars(source, ON), source + 'help_model_enabled = true\n');
  assert.equal(fenceVars(source, OFF), source + 'help_model_enabled = false\n');
  assert.equal(fenceVars(source + 'help_model_enabled = true # rehearsal\n', OFF), source + 'help_model_enabled = false\n');
  assert.equal(fenceVars(source + 'help_model_enabled = false\n', 'ASSESSMENT-OFF'), 'api_image = "SYN-PRIVATE-IMAGE"\nsynthetic_assessment_enabled = false\nhelp_model_enabled = false\n');
  for (const text of ['help_model_enabled = 1', 'help_model_enabled = "true"', 'help_model_enabled = var.x', 'help_model_enabled = false\nhelp_model_enabled = true']) {
    assert.throws(() => fenceVars(text, ON));
  }
});

for (const mode of [ON, OFF]) test(`${mode} accepts its same-image transition, with the provider's read-back and without empty sections`, () => {
  assert.deepEqual(check(mode, helpPlan(mode)), []);
  assert.deepEqual(check(mode, providerReadBack(helpPlan(mode))), []);
  const p = helpPlan(mode); delete p.resource_drift; delete p.output_changes;
  assert.deepEqual(check(mode, p), []);
});

test('the allowlist is compared as JSON: the same entry written with other spacing or key order passes, a different entry does not', () => {
  const spaced = helpPlan(ON);
  edit(spaced, 'after', (c) => { setting(c, 'HELP_MODEL_PROFILE_ALLOWLIST').value = JSON.stringify(committed, null, 2); });
  assert.deepEqual(check(ON, spaced), []);
  const wider = helpPlan(ON);
  edit(wider, 'after', (c) => { setting(c, 'HELP_MODEL_PROFILE_ALLOWLIST').value = canonical({ ...committed, destinationRegions: [...committed.destinationRegions, 'eu-west-1'] }); });
  assert.ok(check(ON, wider).length > 0, 'a destination region the founder did not record is refused');
  const broken = helpPlan(ON);
  edit(broken, 'after', (c) => { setting(c, 'HELP_MODEL_PROFILE_ALLOWLIST').value = '{not json'; });
  assert.ok(check(ON, broken).length > 0);
});

// What both directions refuse, on a plan that is otherwise good.
const common = [
  ['an image change', (p) => edit(p, 'after', (c) => { c.image = c.image.replace(/a/g, 'b'); })],
  ['another environment setting', (p) => edit(p, 'after', (c) => { setting(c, 'NODE_ENV').value = 'development'; })],
  ['a changed medication setting', (p) => edit(p, 'after', (c) => { setting(c, 'MEDICATION_WRITES').value = 'enabled'; })],
  ['the assessment switched on along with it', (p) => edit(p, 'after', (c) => { c.environment.push({ name: 'SYNTHETIC_ASSESSMENT', value: 'enabled' }); })],
  ['an eighth Help setting', (p) => edit(p, 'after', (c) => { c.environment.push({ name: 'HELP_MODEL_DEBUG', value: 'on' }); })],
  ['a secret change', (p) => edit(p, 'after', (c) => { c.secrets = [{ name: 'DATABASE_URL', valueFrom: 'SYN-PRIVATE' }]; })],
  ['a Help setting given as a secret', (p) => { for (const side of ['before', 'after']) edit(p, side, (c) => { c.secrets = [{ name: 'HELP_MODEL_ID', valueFrom: 'SYN-PRIVATE' }]; }); }],
  ['an environment file', (p) => edit(p, 'after', (c) => { c.environmentFiles = [{ value: 'SYN-PRIVATE' }]; })],
  ['a CPU change', (p) => { td(p).after.cpu = '1024'; }],
  ['an unknown container definition', (p) => { td(p).after_unknown.container_definitions = true; }],
  ['a service capacity change', (p) => { svc(p).after.desired_count = 0; }],
  ['an unrelated resource change', (p) => { p.resource_changes.push({ address: 'aws_iam_role_policy_attachment.worker_task_runtime[0]', mode: 'managed', type: 'aws_iam_role_policy_attachment', change: { actions: ['create'], before: null, after: {} } }); }],
  ['the worker instead of the API', (p) => { p.resource_changes[0].address = 'aws_ecs_task_definition.worker[0]'; }],
  ['a missing service update', (p) => { p.resource_changes.splice(1, 1); }],
  ['a missing policy', (p) => { p.resource_changes = p.resource_changes.filter((r) => r.address !== HELP_POLICY.policy); }],
  ['a missing attachment', (p) => { p.resource_changes = p.resource_changes.filter((r) => r.address !== HELP_POLICY.attachment); }],
  ['the policy replaced instead', (p) => { policy(p).actions = ['delete', 'create']; }],
  ['the policy updated in place instead', (p) => { policy(p).actions = ['update']; }],
  ['the policy under another name', (p) => { (policy(p).after ?? policy(p).before).name = 'telesphoros-staging-api-everything'; }],
  ['the policy attached to the worker', (p) => { (attachment(p).after ?? attachment(p).before).role = 'telesphoros-staging-worker-task'; }],
  ['the policy attached to the issuer', (p) => { (attachment(p).after ?? attachment(p).before).role = 'telesphoros-staging-issuer-task'; }],
  ['a data source in another mode', (p) => { res(p, HELP_POLICY.policy).mode = 'data'; }],
  ['an output change', (p) => { p.output_changes.api_log_group = { actions: ['update'] }; }],
  ['drift', (p) => { p.resource_drift.push({ change: { actions: ['update'] } }); }],
  ['another region', (p) => { p.variables.region.value = 'us-west-2'; }],
  ['the production profile', (p) => { p.variables.deployment_profile.value = 'production'; }],
];
for (const mode of [ON, OFF]) test(`${mode} refuses anything beyond Help's settings, its policy and its attachment`, () => {
  for (const [why, change] of common) {
    const p = helpPlan(mode); change(p);
    assert.ok(check(mode, p).length > 0, `${mode} must refuse ${why}`);
  }
});

test("HELP-ON refuses any setting missing, changed, or already present, and any policy wider or other than the reviewed one", () => {
  const refused = [
    ['the switch variable off', (p) => { p.variables.help_model_enabled.value = false; }],
    ['settings already present before', (p) => edit(p, 'before', (c) => { c.environment.push(...HELP_ENV); })],
    ['a setting written twice', (p) => edit(p, 'after', (c) => { c.environment.push({ name: 'HELP_MODEL', value: 'enabled' }); })],
    ...Object.keys(HELP_SETTINGS).flatMap((name) => [
      [`${name} missing`, (p) => edit(p, 'after', (c) => drop(c, name))],
      [`${name} changed`, (p) => edit(p, 'after', (c) => { setting(c, name).value = name === 'HELP_MODEL_PROFILE_ALLOWLIST' ? '{}' : `${setting(c, name).value}0`; })],
    ]),
    ['the hold left in place', (p) => edit(p, 'after', (c) => { setting(c, 'PGX_CLINICAL_HOLD_LIFTED').value = 'false'; })],
    ['a streaming action too', (p) => grant(p, (d) => { d.Statement[0].Action = ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream']; })],
    ['every Bedrock action', (p) => grant(p, (d) => { d.Statement[1].Action = 'bedrock:*'; })],
    ['any model', (p) => grant(p, (d) => { d.Statement[1].Resource = 'arn:aws:bedrock:*::foundation-model/*'; })],
    ['another model', (p) => grant(p, (d) => { d.Statement[1].Resource = d.Statement[1].Resource.map((r) => r.replace('haiku', 'opus')); })],
    ['a fourth region', (p) => grant(p, (d) => { d.Statement[1].Resource = [...d.Statement[1].Resource, 'arn:aws:bedrock:eu-west-1::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0']; })],
    ['the model without the profile condition', (p) => grant(p, (d) => { delete d.Statement[1].Condition; })],
    ['the condition on another profile', (p) => grant(p, (d) => { d.Statement[1].Condition.StringEquals['bedrock:InferenceProfileArn'] = 'arn:aws:bedrock:us-east-2:111122223333:inference-profile/global.anything'; })],
    ['a weaker condition operator', (p) => grant(p, (d) => { d.Statement[1].Condition = { StringLike: d.Statement[1].Condition.StringEquals }; })],
    ['a third statement', (p) => grant(p, (d) => { d.Statement.push({ Effect: 'Allow', Action: 's3:GetObject', Resource: '*' }); })],
    ['a NotAction statement', (p) => grant(p, (d) => { d.Statement[0] = { ...d.Statement[0], NotAction: 'iam:*' }; delete d.Statement[0].Action; })],
    ['the profile in another account', (p) => grant(p, (d) => { d.Statement[0].Resource = d.Statement[0].Resource.replace('111122223333', '999999999999'); })],
    ['a policy unknown at plan time', (p) => { policy(p).after.policy = null; policy(p).after_unknown.policy = true; }],
    ['a policy that is not JSON', (p) => { policy(p).after.policy = 'Allow everything'; }],
    ['an attachment naming an existing policy', (p) => { attachment(p).after.policy_arn = 'arn:aws:iam::aws:policy/AdministratorAccess'; attachment(p).after_unknown.policy_arn = false; }],
  ];
  for (const [why, change] of refused) {
    const p = helpPlan(ON); change(p);
    assert.ok(check(ON, p).length > 0, `HELP-ON must refuse ${why}`);
  }
});

test('HELP-OFF removes every setting whatever its value, and deletes exactly the policy and the attachment it holds', () => {
  const changedCap = helpPlan(OFF);
  edit(changedCap, 'before', (c) => { setting(c, 'HELP_MODEL_TENANT_DAILY_CAP').value = '5'; });
  assert.deepEqual(check(OFF, changedCap), [], 'the way back does not depend on the values switched on');
  const refused = [
    ['the switch variable on', (p) => { p.variables.help_model_enabled.value = true; }],
    ['a setting left behind', (p) => edit(p, 'after', (c) => { c.environment.push(HELP_ENV[0]); })],
    ['the hold left lifted', (p) => edit(p, 'after', (c) => { c.environment.push(HELP_ENV.at(-1)); })],
    ['a task that was never switched on', (p) => edit(p, 'before', (c) => { for (const name of Object.keys(HELP_SETTINGS)) drop(c, name); })],
    ['a task with only some settings', (p) => edit(p, 'before', (c) => drop(c, 'HELP_MODEL_REGION'))],
    ['the attachment of another policy', (p) => { attachment(p).before.policy_arn = 'arn:aws:iam::111122223333:policy/telesphoros-staging-app-runtime'; }],
  ];
  for (const [why, change] of refused) {
    const p = helpPlan(OFF); change(p);
    assert.ok(check(OFF, p).length > 0, `HELP-OFF must refuse ${why}`);
  }
});

test('no other mode accepts a help plan, and the help modes accept no other family', () => {
  for (const mode of ['MIGRATE', 'IMAGE', 'INFRA', 'FENCE-CLOSE', 'FENCE-OPEN', 'ASSESSMENT-ON', 'ASSESSMENT-OFF', 'SIGNER-KEYS-ON', 'SIGNER-KEYS-OFF']) {
    for (const helpMode of [ON, OFF]) assert.ok(check(mode, helpPlan(helpMode)).length > 0, `${mode} must refuse a ${helpMode} plan`);
  }
  assert.ok(check(ON, assessmentPlan('ASSESSMENT-ON')).length > 0, 'an assessment plan is not a help plan');
  assert.ok(check(OFF, fencePlan('FENCE-CLOSE')).length > 0, 'a fence plan is not a help plan');
  // The settings without the permission, or the permission without the settings, is not the reviewed shape either.
  const noPolicy = helpPlan(ON); noPolicy.resource_changes = noPolicy.resource_changes.slice(0, 2);
  assert.ok(check(ON, noPolicy).length > 0);
  const quietly = assessmentPlan('ASSESSMENT-ON');
  for (const side of ['before', 'after']) edit(quietly, side, (c) => c.environment.push(...HELP_ENV));
  assert.deepEqual(check('ASSESSMENT-ON', quietly), [], 'switching the assessment on a task that already has Help on leaves Help alone');
  const along = assessmentPlan('ASSESSMENT-ON');
  edit(along, 'after', (c) => c.environment.push(...HELP_ENV));
  assert.ok(check('ASSESSMENT-ON', along).length > 0, 'the assessment may not switch Help on along with it');
});

test('the command line passes a good plan and refuses a bad one, naming the family', () => {
  const dir = mkdtempSync(join(tmpdir(), 'help-plan-'));
  const script = new URL('./release-check.mjs', import.meta.url).pathname;
  try {
    const good = join(dir, 'good.json'); writeFileSync(good, JSON.stringify(helpPlan(ON)));
    const passed = spawnSync(process.execPath, [script, ON, good, FENCE_IMAGE, FENCE_IMAGE], { encoding: 'utf8' });
    assert.equal(passed.status, 0, passed.stderr);
    const badPlan = helpPlan(ON); grant(badPlan, (d) => { d.Statement[1].Action = 'bedrock:*'; });
    const bad = join(dir, 'bad.json'); writeFileSync(bad, JSON.stringify(badPlan));
    const refused = spawnSync(process.execPath, [script, ON, bad, FENCE_IMAGE, FENCE_IMAGE], { encoding: 'utf8' });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /REFUSED: Help's policy must allow exactly bedrock:InvokeModel/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
