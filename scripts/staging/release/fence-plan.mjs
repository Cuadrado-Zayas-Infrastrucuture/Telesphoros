// Narrow configuration-only plans. Existing MIGRATE/IMAGE/INFRA shapes are not changed.
// One engine for the reviewed one-flag transitions (fence-vars.mjs): the medication fence, since spec 032 S3 PR 3c-3a the synthetic assessment,
// since spec 033-23 H1 the knowledge signers' public keys, and since spec 053 C4d Help's model. All keep one image, replace only the API task
// definition and move its service in place; they differ in WHICH environment settings may change. Help's model alone also creates (HELP-ON) or
// deletes (HELP-OFF) one IAM policy and its attachment to the API task role, each checked by content.
import { readFileSync } from 'node:fs';
import { canonical, harmlessDrift } from './plan-drift.mjs';
import { FLAG_MODES } from './fence-vars.mjs';

/** What ASSESSMENT-ON installs in the API task and ASSESSMENT-OFF removes: exactly what api-compute.tf writes (its guard reads this constant). */
export const ASSESSMENT_SETTINGS = { SYNTHETIC_ASSESSMENT: 'enabled', SYNTHETIC_KNOWLEDGE_DIR: '/app/synthetic-knowledge' };
/** What SIGNER-KEYS-ON installs and SIGNER-KEYS-OFF removes: knowledge-signing.tf's jsonencode of signer id => public key PEM, or with ML-DSA on,
 * signer id => { algorithm => public key PEM } (its guard reads this). */
export const SIGNER_KEYS_SETTING = 'KNOWLEDGE_SIGNER_KEYS';
/** The founder's FR-016 entry for Help's geographic profile, committed once; help-model.tf gives the API task this file's content. */
export const HELP_ALLOWLIST = JSON.parse(readFileSync(new URL('../../../apps/ai-service/evals/help/profile-allowlist.json', import.meta.url), 'utf8'));
/**
 * What HELP-ON installs in the API task and HELP-OFF removes: exactly what help-model.tf writes (its guard reads this constant). The clinical
 * hold's switch is named here only as plan text to compare, never read (.github/ci/clinical-hold.test.mjs lists this file as a namer). The
 * allowlist is the committed entry as Terraform's jsonencode writes it (keys sorted, no spaces); it is compared as JSON, not as text.
 */
export const HELP_SETTINGS = {
  HELP_MODEL: 'enabled',
  HELP_MODEL_ID: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
  HELP_MODEL_REGION: 'us-east-2',
  HELP_MODEL_PROFILE_ALLOWLIST: canonical(HELP_ALLOWLIST),
  HELP_MODEL_TENANT_DAILY_CAP: '50',
  HELP_MODEL_FLEET_MONTHLY_CAP: '1000',
  PGX_CLINICAL_HOLD_LIFTED: 'true',
};
/** The two resources Help's model adds beside the task definition and service, and the names Terraform gives them in staging. */
export const HELP_POLICY = { policy: 'aws_iam_policy.api_help_model[0]', attachment: 'aws_iam_role_policy_attachment.api_help_model[0]',
  name: 'telesphoros-staging-api-help-model', role: 'telesphoros-staging-api-task' };
const FAMILIES = {
  medication: { word: 'fence', what: 'medication setting', variable: 'medication_writes_enabled', names: ['MEDICATION_WRITES'] },
  assessment: { word: 'assessment', what: 'assessment settings', variable: 'synthetic_assessment_enabled', names: Object.keys(ASSESSMENT_SETTINGS) },
  signerKeys: { word: 'signer keys', what: 'signer public keys', variable: 'knowledge_signer_keys_on_api', names: [SIGNER_KEYS_SETTING] },
  help: { word: 'help model', what: 'help model settings', variable: 'help_model_enabled', names: Object.keys(HELP_SETTINGS), extra: [HELP_POLICY.policy, HELP_POLICY.attachment] },
};
const MODES = {
  'FENCE-CLOSE': { family: FAMILIES.medication, on: false },
  'FENCE-OPEN': { family: FAMILIES.medication, on: true },
  'ASSESSMENT-OFF': { family: FAMILIES.assessment, on: false },
  'ASSESSMENT-ON': { family: FAMILIES.assessment, on: true },
  'SIGNER-KEYS-OFF': { family: FAMILIES.signerKeys, on: false },
  'SIGNER-KEYS-ON': { family: FAMILIES.signerKeys, on: true },
  'HELP-OFF': { family: FAMILIES.help, on: false },
  'HELP-ON': { family: FAMILIES.help, on: true },
};
if (canonical(Object.keys(MODES).sort()) !== canonical([...FLAG_MODES].sort())) throw new Error('fence-plan.mjs and fence-vars.mjs disagree about the one-flag modes');

const imagePattern = /^([0-9]{12})\.dkr\.ecr\.us-east-2\.amazonaws\.com\/telesphoros-staging-api@sha256:[0-9a-f]{64}$/;
const computed = ['arn', 'arn_without_revision', 'id', 'revision'];
// Read back by the provider on every replacement, not set here (first real FENCE-CLOSE plan, 2026-11-02): fault injection, which must stay off,
// and each volume's configure_at_launch.
const providerComputed = (path) => path === 'enable_fault_injection' || /^volume\.[0-9]+\.configure_at_launch$/.test(path);
const unknowns = (value, prefix = '') => value === true ? [prefix] : value && typeof value === 'object'
  ? Object.entries(value).flatMap(([key, child]) => unknowns(child, prefix ? `${prefix}.${key}` : key)) : [];
const without = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
// AWS stores an unchanged definition with empty strings, lists and maps where the configuration has none, and with hostPort equal to
// containerPort (awsvpc). Those read as absent on both sides, so only a real difference remains.
const empty = (v) => v === null || v === '' || (Array.isArray(v) && v.length === 0) || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
const settled = (v) => Array.isArray(v) ? v.map(settled) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, settled(x)]).filter(([, x]) => !empty(x))) : v;
const off = (v) => v === false || v === null || v === undefined;
function definition(value, names) {
  const containers = JSON.parse(value.container_definitions);
  if (!Array.isArray(containers) || containers.length !== 1 || containers[0].name !== 'api') throw new Error();
  const container = containers[0];
  if (!Array.isArray(container.environment) || !container.environment.every((e) => typeof e.name === 'string' && typeof e.value === 'string') ||
    new Set(container.environment.map((e) => e.name)).size !== container.environment.length) throw new Error();
  if (container.environmentFiles !== undefined && (!Array.isArray(container.environmentFiles) || container.environmentFiles.length) ||
    container.secrets !== undefined && (!Array.isArray(container.secrets) || container.secrets.some((s) => names.includes(s.name)))) throw new Error();
  const settings = Object.fromEntries(names.map((name) => [name, container.environment.find((e) => e.name === name)?.value]));
  const remaining = container.environment.filter((e) => !names.includes(e.name)).sort((a, b) => a.name.localeCompare(b.name));
  const ports = container.portMappings?.map(({ hostPort, ...port }) => (hostPort === undefined || hostPort === port.containerPort ? port : { ...port, hostPort }));
  const volumes = value.volume?.map((volume) => without(volume, ['configure_at_launch']));
  return { settings, image: container.image, normal: settled({ ...without(value, [...computed, 'enable_fault_injection']), volume: volumes,
    container_definitions: [{ ...container, portMappings: ports, environment: remaining }] }) };
}

// A public key as aws_kms_public_key writes it: base64 lines between the PUBLIC KEY markers, and nothing after the end marker.
const PUBLIC_KEY_PEM = /^-----BEGIN PUBLIC KEY-----\n(?:[A-Za-z0-9+/=]{1,64}\n){1,64}-----END PUBLIC KEY-----\n?$/;
/** The algorithms a signer's entry may name (post-quantum plan, slice B; apps/backend/src/services/knowledge/signatures.ts). */
const SIGNER_ALGORITHMS = ['ecdsa-p256-sha256', 'ml-dsa-65'];
/** A signer's public keys: one PEM (the P-256 form before ML-DSA), or an object of algorithm to PEM naming one or both algorithms; else null. */
function signerPems(entry) {
  if (typeof entry === 'string') return [entry];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const names = Object.keys(entry);
  return names.length > 0 && names.every((name) => SIGNER_ALGORITHMS.includes(name)) ? Object.values(entry) : null;
}
/** The sorted signer ids of a well-formed KNOWLEDGE_SIGNER_KEYS (at least two signers, distinct public keys throughout), or null. */
function signerIds(value) {
  if (typeof value !== 'string') return null;
  let keys;
  try { keys = JSON.parse(value); } catch { return null; }
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return null;
  const entries = Object.entries(keys);
  const pems = entries.map(([, entry]) => signerPems(entry));
  if (entries.length < 2 || !entries.every(([id], i) => /^[a-z0-9][a-z0-9-]{1,62}$/.test(id) && pems[i] !== null && pems[i].every((pem) => typeof pem === 'string' && PUBLIC_KEY_PEM.test(pem)))) return null;
  const all = pems.flat();
  if (new Set(all).size !== all.length) return null;
  return entries.map(([id]) => id).sort();
}

/** Whether the API task's settings make the requested transition: the medication flag (enabled/disabled), the assessment's two settings (both or
 * neither), or the signer keys: switching on gives a task that had none one key per signer the plan names; switching off removes well-formed keys
 * whatever signers are named now, because it is the way back. */
function transitionOk({ family, on }, before, after, signers) {
  if (family === FAMILIES.signerKeys) {
    const was = before.settings[SIGNER_KEYS_SETTING];
    const now = after.settings[SIGNER_KEYS_SETTING];
    if (!on) return signerIds(was) !== null && now === undefined;
    const named = signers && typeof signers === 'object' && !Array.isArray(signers) ? Object.keys(signers).sort() : null;
    const carried = signerIds(now);
    return was === undefined && named !== null && carried !== null && canonical(carried) === canonical(named);
  }
  if (family === FAMILIES.medication) {
    const was = before.settings.MEDICATION_WRITES;
    return after.settings.MEDICATION_WRITES === (on ? 'enabled' : 'disabled') && (on ? was === 'disabled' : was === undefined || was === 'enabled');
  }
  const none = (s) => family.names.every((name) => s[name] === undefined);
  if (family === FAMILIES.help) {
    // Switching on: every setting absent before, exactly the reviewed values after (the allowlist compared as JSON). Switching off: every setting
    // present before, whatever its value, and none after, because it is the way back.
    const full = (s) => family.names.every((name) => name === 'HELP_MODEL_PROFILE_ALLOWLIST' ? sameJson(s[name], HELP_SETTINGS[name]) : s[name] === HELP_SETTINGS[name]);
    const present = (s) => family.names.every((name) => typeof s[name] === 'string');
    return on ? none(before.settings) && full(after.settings) : present(before.settings) && none(after.settings);
  }
  const full = (s) => family.names.every((name) => s[name] === ASSESSMENT_SETTINGS[name]);
  return on ? none(before.settings) && full(after.settings) : full(before.settings) && none(after.settings);
}

function sameJson(text, expected) {
  if (typeof text !== 'string') return false;
  try { return canonical(JSON.parse(text)) === canonical(JSON.parse(expected)); } catch { return false; }
}

/** The ARNs Help's policy names, for the staging account: the profile in us-east-2, and the model in each region the profile routes to. */
export function helpPolicyDocument(account) {
  const profile = `arn:aws:bedrock:${HELP_SETTINGS.HELP_MODEL_REGION}:${account}:inference-profile/${HELP_SETTINGS.HELP_MODEL_ID}`;
  const model = HELP_SETTINGS.HELP_MODEL_ID.replace(/^us\./, '');
  return { Version: '2012-10-17', Statement: [
    { Sid: 'HelpModelProfile', Effect: 'Allow', Action: ['bedrock:InvokeModel'], Resource: [profile] },
    { Sid: 'HelpModelThroughProfile', Effect: 'Allow', Action: ['bedrock:InvokeModel'],
      Resource: HELP_ALLOWLIST.destinationRegions.map((region) => `arn:aws:bedrock:${region}::foundation-model/${model}`).sort(),
      Condition: { StringEquals: { 'bedrock:InferenceProfileArn': [profile] } } },
  ] };
}

/** An IAM policy document with each single value written as a one-item list and every list sorted, so the same grant compares equal. */
function policyShape(text) {
  const doc = JSON.parse(text);
  const list = (v) => (Array.isArray(v) ? [...v] : [v]).sort();
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !Array.isArray(doc.Statement)) throw new Error();
  return { ...doc, Statement: doc.Statement.map((st) => {
    const out = { ...st };
    for (const key of ['Action', 'NotAction', 'Resource', 'NotResource']) if (key in out) out[key] = list(out[key]);
    if (out.Condition && typeof out.Condition === 'object') {
      out.Condition = Object.fromEntries(Object.entries(out.Condition).map(([test, pairs]) => [test, Object.fromEntries(Object.entries(pairs).map(([k, v]) => [k, list(v)]))]));
    }
    return out;
  }) };
}

/** Each reason Help's policy and attachment are not exactly what HELP-ON creates or HELP-OFF deletes; empty when they are. */
function helpPolicyProblems(on, policy, attachment, account) {
  const out = [];
  const need = (ok, reason) => { if (!ok) out.push(reason); };
  const action = on ? '["create"]' : '["delete"]';
  need(policy.type === 'aws_iam_policy' && canonical(policy.change.actions) === action, `help model plan must ${on ? 'create' : 'delete'} Help's IAM policy`);
  need(attachment.type === 'aws_iam_role_policy_attachment' && canonical(attachment.change.actions) === action, `help model plan must ${on ? 'create' : 'delete'} the policy's attachment`);
  const p = on ? policy.change.after : policy.change.before;
  const a = on ? attachment.change.after : attachment.change.before;
  need(p?.name === HELP_POLICY.name && (p?.path ?? '/') === '/', "Help's policy must be telesphoros-staging-api-help-model");
  need(a?.role === HELP_POLICY.role, "Help's policy must be attached to the API task role and nothing else");
  if (on) {
    need(policy.change.after_unknown?.policy !== true && typeof p?.policy === 'string' && canonical(policyShape(p.policy)) === canonical(helpPolicyDocument(account)),
      "Help's policy must allow exactly bedrock:InvokeModel on the pinned profile, and on its model only through that profile");
    need(a?.policy_arn == null && attachment.change.after_unknown?.policy_arn === true, "the attachment must name the policy this plan creates");
  } else {
    need(typeof p?.arn === 'string' && a?.policy_arn === p.arn, "the attachment must be the one of Help's policy");
  }
  return out;
}

export function flagProblems(mode, plan, oldImage, newImage) {
  const out = [];
  const need = (ok, reason) => { if (!ok) out.push(reason); };
  const spec = MODES[mode];
  const w = spec?.family.word ?? 'fence';
  try {
    const image = imagePattern.exec(oldImage ?? '');
    if (!spec || !image || oldImage !== newImage) return [`${w} transitions require one unchanged digest-pinned staging image`];
    if (!plan || !/^1\./.test(plan.format_version ?? '') || !Array.isArray(plan.resource_changes)) return [`invalid ${w} plan`];
    need(plan.complete === true && plan.applyable === true && plan.errored !== true, `${w} plan must be complete, applicable and error-free`);
    const variable = (key) => plan.variables?.[key]?.value;
    need(variable('deployment_profile') === 'synthetic' && variable('environment') === 'staging' && variable('region') === 'us-east-2', `${w} target must be synthetic us-east-2 staging`);
    need(variable('api_image') === oldImage && variable('api_migrate_image') === oldImage, `${w} plan must keep both image variables unchanged`);
    need(variable(spec.family.variable) === spec.on, `${w} variable must match the requested direction`);
    need(plan.resource_drift === undefined || Array.isArray(plan.resource_drift) && plan.resource_drift.every((d) => canonical(d.change?.actions) === '["no-op"]' || harmlessDrift(d, plan)), `${w} plan has drift outside the reviewed harmless list`);
    need(plan.output_changes === undefined || plan.output_changes !== null && typeof plan.output_changes === 'object' && Object.values(plan.output_changes).every((v) => canonical(v.actions) === '["no-op"]'), `${w} plan must not change outputs`);
    const changes = plan.resource_changes.filter((r) => !['["no-op"]', '["read"]'].includes(canonical(r.change?.actions)));
    const task = changes.find((r) => r.address === 'aws_ecs_task_definition.api[0]');
    const service = changes.find((r) => r.address === 'aws_ecs_service.api[0]');
    const extra = spec.family.extra ?? [];
    const extras = extra.map((address) => changes.find((r) => r.address === address));
    if (changes.length !== 2 + extra.length || !task || !service || extras.some((r) => !r) || changes.some((r) => r.mode !== 'managed' || r.deposed || r.change?.importing)) {
      return [...out, extra.length ? `${w} plan changes only the API task definition and service, Help's IAM policy and its attachment` : `${w} plan changes only the API task definition and service`];
    }
    if (spec.family === FAMILIES.help) out.push(...helpPolicyProblems(spec.on, extras[0], extras[1], image[1]));
    need(task.type === 'aws_ecs_task_definition' && ['["delete","create"]', '["create","delete"]'].includes(canonical(task.change.actions)), `${w} plan must replace the API task definition`);
    need(service.type === 'aws_ecs_service' && canonical(service.change.actions) === '["update"]', `${w} plan must update the API service in place`);
    const before = definition(task.change.before, spec.family.names);
    const after = definition(task.change.after, spec.family.names);
    need(before.image === oldImage && after.image === oldImage, `${w} task images must remain unchanged`);
    need(canonical(before.normal) === canonical(after.normal), `${w} task definition changes beyond the ${spec.family.what}`);
    need(transitionOk(spec, before, after, variable('knowledge_signers')), `${w} task setting must make the requested transition`);
    need(computed.every((key) => task.change.after_unknown?.[key] !== true || task.change.after[key] == null) && task.change.after_unknown?.arn === true && unknowns(task.change.after_unknown).every((key) => computed.includes(key) || providerComputed(key)), `${w} task has unexpected unknown attributes`);
    need(off(task.change.before.enable_fault_injection) && (task.change.after_unknown?.enable_fault_injection === true ? task.change.after.enable_fault_injection == null : off(task.change.after.enable_fault_injection)),
      `${w} task must keep fault injection off`);
    const arn = task.change.before.arn;
    const family = `arn:aws:ecs:us-east-2:${image[1]}:task-definition/telesphoros-staging-api:`;
    need(typeof arn === 'string' && arn.startsWith(family) && /^[1-9][0-9]*$/.test(arn.slice(family.length)) && task.change.before.family === 'telesphoros-staging-api', `${w} source task identity is invalid`);
    const s = service.change;
    need(s.before.wait_for_steady_state === true && s.after.wait_for_steady_state === true && Number.isInteger(s.after.desired_count) && s.after.desired_count > 0, `${w} service must retain serving capacity and wait for steady state`);
    need(s.before.task_definition === arn && s.after.task_definition == null && s.after_unknown?.task_definition === true &&
      unknowns(s.after_unknown).every((key) => key === 'task_definition') && canonical(without(s.before, ['task_definition'])) === canonical(without(s.after, ['task_definition'])),
    `${w} service may only move its task definition`);
    const config = plan.configuration?.root_module?.resources?.find((r) => r.address === 'aws_ecs_service.api');
    const references = config?.expressions?.task_definition?.references;
    const allowed = ['aws_ecs_task_definition.api[0].arn', 'aws_ecs_task_definition.api[0]', 'aws_ecs_task_definition.api'];
    need(Array.isArray(references) && references.includes('aws_ecs_task_definition.api[0].arn') && references.every((r) => allowed.includes(r)), `${w} service must reference the API task definition`);
  } catch {
    out.push(`invalid ${w} plan attributes`);
  }
  return out;
}
