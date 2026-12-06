// Invented Terraform show JSON; never a live account or saved plan.
import { HELP_SETTINGS, helpPolicyDocument } from './fence-plan.mjs';
export const FENCE_IMAGE = '111122223333.dkr.ecr.us-east-2.amazonaws.com/telesphoros-staging-api@sha256:' + 'a'.repeat(64);
export function fencePlan(mode = 'FENCE-CLOSE', missing = false, runningImage = FENCE_IMAGE) {
  const opening = mode === 'FENCE-OPEN';
  const arn = 'arn:aws:ecs:us-east-2:111122223333:task-definition/telesphoros-staging-api:12';
  const before = { arn, id: arn, arn_without_revision: arn.slice(0, arn.lastIndexOf(':')), revision: 12, family: 'telesphoros-staging-api', cpu: '512',
    container_definitions: JSON.stringify([{ name: 'api', image: runningImage, environment: [{ name: 'NODE_ENV', value: 'production' },
      ...(missing ? [] : [{ name: 'MEDICATION_WRITES', value: opening ? 'disabled' : 'enabled' }])], secrets: [], readonlyRootFilesystem: true }]) };
  const after = { ...before, arn: null, id: null, arn_without_revision: null, revision: null,
    container_definitions: JSON.stringify([{ name: 'api', image: runningImage, environment: [{ name: 'NODE_ENV', value: 'production' },
      { name: 'MEDICATION_WRITES', value: opening ? 'enabled' : 'disabled' }], secrets: [], readonlyRootFilesystem: true }]) };
  return { format_version: '1.2', complete: true, applyable: true, errored: false, resource_drift: [], output_changes: {},
    variables: Object.fromEntries(Object.entries({ deployment_profile: 'synthetic', environment: 'staging', region: 'us-east-2',
      api_image: runningImage, api_migrate_image: runningImage, medication_writes_enabled: opening }).map(([k, value]) => [k, { value }])),
    configuration: { root_module: { resources: [{ address: 'aws_ecs_service.api', expressions: { task_definition: { references: ['aws_ecs_task_definition.api[0].arn', 'aws_ecs_task_definition.api'] } } }] } },
    resource_changes: [
      { address: 'aws_ecs_task_definition.api[0]', mode: 'managed', type: 'aws_ecs_task_definition', change: { actions: ['delete', 'create'], before, after,
        after_unknown: { arn: true, id: true, arn_without_revision: true, revision: true } } },
      { address: 'aws_ecs_service.api[0]', mode: 'managed', type: 'aws_ecs_service', change: { actions: ['update'], before: { task_definition: arn, desired_count: 1, wait_for_steady_state: true },
        after: { task_definition: null, desired_count: 1, wait_for_steady_state: true }, after_unknown: { task_definition: true } } },
    ],
  };
}

/** The two settings ASSESSMENT-ON installs in the API task (and ASSESSMENT-OFF removes), as the container definition lists them. */
export const ASSESSMENT_ENV = [{ name: 'SYNTHETIC_ASSESSMENT', value: 'enabled' }, { name: 'SYNTHETIC_KNOWLEDGE_DIR', value: '/app/synthetic-knowledge' }];
/** The same resources and variables as fencePlan, for the synthetic assessment: ON adds both settings to the API task, OFF removes both. */
export function assessmentPlan(mode = 'ASSESSMENT-ON', runningImage = FENCE_IMAGE) {
  const on = mode === 'ASSESSMENT-ON';
  const plan = fencePlan('FENCE-CLOSE', false, runningImage);
  const { before, after } = plan.resource_changes[0].change;
  const containers = (withSettings) => JSON.stringify([{ name: 'api', image: runningImage, environment: [{ name: 'NODE_ENV', value: 'production' },
    { name: 'MEDICATION_WRITES', value: 'disabled' }, ...(withSettings ? ASSESSMENT_ENV : [])], secrets: [], readonlyRootFilesystem: true }]);
  before.container_definitions = containers(!on);
  after.container_definitions = containers(on);
  delete plan.variables.medication_writes_enabled;
  plan.variables.synthetic_assessment_enabled = { value: on };
  return plan;
}

/** Invented signers and public keys, in the shape aws_kms_public_key gives (a SubjectPublicKeyInfo PEM): never a real key or account. */
export const SIGNERS = { jan: 'arn:aws:iam::111122223333:role/example-knowledge-signer-jan', kevin: 'arn:aws:iam::111122223333:role/example-knowledge-signer-kevin' };
export const signerPem = (letter) => {
  const body = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + letter.repeat(52);
  return `-----BEGIN PUBLIC KEY-----\n${body.slice(0, 64)}\n${body.slice(64)}\n-----END PUBLIC KEY-----\n`;
};
/** KNOWLEDGE_SIGNER_KEYS as Terraform writes it: jsonencode of signer id => PEM, one entry per knowledge_signers id. */
export const signerKeysValue = (ids = Object.keys(SIGNERS)) => JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, signerPem('ABCDEFGHIJKLMNOPQRST'[i])])));
/** An invented ML-DSA-65 public key PEM of the real size (a 1974-byte SubjectPublicKeyInfo is 2632 base64 characters, 64 to a line). */
export const mlDsaPem = (letter) => {
  const body = 'MIIHsjALBglghkgBZQMEAxIDggehAA' + letter.repeat(2602);
  return `-----BEGIN PUBLIC KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----\n`;
};
/** KNOWLEDGE_SIGNER_KEYS as Terraform writes it with knowledge_signer_ml_dsa on: signer id => { algorithm => PEM }, both keys per signer. */
export const signerKeysValueBoth = (ids = Object.keys(SIGNERS)) =>
  JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, { 'ecdsa-p256-sha256': signerPem('ABCDEFGHIJKLMNOPQRST'[i]), 'ml-dsa-65': mlDsaPem('abcdefghijklmnopqrst'[i]) }])));
/** The same resources as fencePlan, for the signer keys: SIGNER-KEYS-ON adds KNOWLEDGE_SIGNER_KEYS to the API task, SIGNER-KEYS-OFF removes it. */
export function signerKeysPlan(mode = 'SIGNER-KEYS-ON', runningImage = FENCE_IMAGE) {
  const on = mode === 'SIGNER-KEYS-ON';
  const plan = fencePlan('FENCE-CLOSE', false, runningImage);
  const { before, after } = plan.resource_changes[0].change;
  const containers = (withKeys) => JSON.stringify([{ name: 'api', image: runningImage, environment: [{ name: 'NODE_ENV', value: 'production' },
    { name: 'MEDICATION_WRITES', value: 'disabled' }, ...(withKeys ? [{ name: 'KNOWLEDGE_SIGNER_KEYS', value: signerKeysValue() }] : [])], secrets: [], readonlyRootFilesystem: true }]);
  before.container_definitions = containers(!on);
  after.container_definitions = containers(on);
  delete plan.variables.medication_writes_enabled;
  plan.variables.knowledge_signer_keys_on_api = { value: on };
  plan.variables.knowledge_signers = { value: { ...SIGNERS } };
  return plan;
}

/** What the provider reads back on a real replacement (the first live FENCE-CLOSE plan, 2026-11-02), with invented values. */
export function providerReadBack(plan) {
  const task = plan.resource_changes[0].change;
  const volume = { name: 'scratch', host_path: '', docker_volume_configuration: [], efs_volume_configuration: [] };
  const read = (side, extra) => { const c = JSON.parse(task[side].container_definitions); Object.assign(c[0], extra); task[side].container_definitions = JSON.stringify(c); };
  read('before', { portMappings: [{ containerPort: 3000, hostPort: 3000, protocol: 'tcp' }], systemControls: [], volumesFrom: [] });
  read('after', { portMappings: [{ containerPort: 3000, protocol: 'tcp' }] });
  Object.assign(task.before, { ipc_mode: '', pid_mode: '', tags: {}, enable_fault_injection: false, volume: [{ ...volume, configure_at_launch: false }] });
  Object.assign(task.after, { ipc_mode: null, pid_mode: null, tags: null, enable_fault_injection: null, volume: [volume] });
  Object.assign(task.after_unknown, { enable_fault_injection: true, volume: [{ configure_at_launch: true, docker_volume_configuration: [] }], tags_all: {} });
  plan.resource_drift = [
    { address: 'aws_db_instance.main', mode: 'managed', type: 'aws_db_instance', change: { actions: ['update'],
      before: { latest_restorable_time: '2026-01-01T00:00:00Z' }, after: { latest_restorable_time: '2026-01-02T00:00:00Z' } } },
    { address: 'aws_cloudwatch_metric_alarm.example[0]', mode: 'managed', type: 'aws_cloudwatch_metric_alarm', change: { actions: ['update'],
      before: { dimensions: null, ok_actions: null }, after: { dimensions: {}, ok_actions: [] } } },
  ];
  return plan;
}

/** Help's seven settings as the container definition lists them after HELP-ON (and before HELP-OFF): exactly what help-model.tf writes. */
export const HELP_ENV = Object.entries(HELP_SETTINGS).map(([name, value]) => ({ name, value }));
/** The same task and service as fencePlan, for Help's model: HELP-ON adds the seven settings to the API task and creates Help's policy and its
 * attachment to the API task role; HELP-OFF removes the settings and deletes both. The policy document is the one the AWS provider writes. */
export function helpPlan(mode = 'HELP-ON', runningImage = FENCE_IMAGE) {
  const on = mode === 'HELP-ON';
  const plan = fencePlan('FENCE-CLOSE', false, runningImage);
  const { before, after } = plan.resource_changes[0].change;
  const containers = (withSettings) => JSON.stringify([{ name: 'api', image: runningImage, environment: [{ name: 'NODE_ENV', value: 'production' },
    { name: 'MEDICATION_WRITES', value: 'disabled' }, ...(withSettings ? HELP_ENV : [])], secrets: [], readonlyRootFilesystem: true }]);
  before.container_definitions = containers(!on);
  after.container_definitions = containers(on);
  delete plan.variables.medication_writes_enabled;
  plan.variables.help_model_enabled = { value: on };
  // As aws_iam_policy_document writes it: a single action or resource as a string, the statements in the order written.
  const doc = helpPolicyDocument('111122223333');
  const written = JSON.stringify({ Version: doc.Version, Statement: doc.Statement.map(({ Action, Resource, Condition, ...rest }) => ({ ...rest,
    Action: Action.length === 1 ? Action[0] : Action, Resource: Resource.length === 1 ? Resource[0] : Resource,
    ...(Condition ? { Condition: { StringEquals: { 'bedrock:InferenceProfileArn': Condition.StringEquals['bedrock:InferenceProfileArn'][0] } } } : {}) })) });
  const policyArn = 'arn:aws:iam::111122223333:policy/telesphoros-staging-api-help-model';
  const policy = { name: 'telesphoros-staging-api-help-model', path: '/', description: "Help's pinned model through its geographic profile, for the Telesphoros API (spec 053 C4d).", policy: written };
  const attachment = { role: 'telesphoros-staging-api-task' };
  plan.resource_changes.push(on
    ? { address: 'aws_iam_policy.api_help_model[0]', mode: 'managed', type: 'aws_iam_policy', change: { actions: ['create'], before: null,
      after: { ...policy, name_prefix: null, tags: null }, after_unknown: { arn: true, id: true, policy_id: true, attachment_count: true, tags_all: true } } }
    : { address: 'aws_iam_policy.api_help_model[0]', mode: 'managed', type: 'aws_iam_policy', change: { actions: ['delete'],
      before: { ...policy, arn: policyArn, id: policyArn, policy_id: 'ANPAEXAMPLEEXAMPLE0001', tags: {}, tags_all: {} }, after: null, after_unknown: {} } },
  on
    ? { address: 'aws_iam_role_policy_attachment.api_help_model[0]', mode: 'managed', type: 'aws_iam_role_policy_attachment', change: { actions: ['create'], before: null,
      after: { ...attachment }, after_unknown: { id: true, policy_arn: true } } }
    : { address: 'aws_iam_role_policy_attachment.api_help_model[0]', mode: 'managed', type: 'aws_iam_role_policy_attachment', change: { actions: ['delete'],
      before: { ...attachment, policy_arn: policyArn, id: 'telesphoros-staging-api-task-20261206000000000000000001' }, after: null, after_unknown: {} } });
  return plan;
}
