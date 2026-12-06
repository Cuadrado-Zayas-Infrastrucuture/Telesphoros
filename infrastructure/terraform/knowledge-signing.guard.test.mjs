// Guards for the knowledge signing keys (knowledge-signing.tf), audit finding CLIN-01. Imported by guard.test.mjs, so `pnpm test:infra` runs it. Like the
// other guards it reads Terraform TEXT: `knowledgeSigningProblems` returns what is wrong with a copy (empty when nothing is), and the tests run it on the real
// files and on deliberately broken copies, so every rule has been seen to fail.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REVIEWER_KEY_ID, REVIEWER_ML_DSA_ALIAS } from '../../scripts/staging/release/clinical-review.mjs';
import { SIGNER_KEYS_SETTING } from '../../scripts/staging/release/fence-plan.mjs';
import { FLAGS } from '../../scripts/staging/release/fence-vars.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const files = { signing: read('./knowledge-signing.tf'), compute: read('./api-compute.tf') };

const squash = (s) => s.replace(/[ \t]+/g, ' ');
const code = (text) =>
  text
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');

export function knowledgeSigningProblems({ signing, compute, setting = SIGNER_KEYS_SETTING, flag = FLAGS['SIGNER-KEYS-ON'][0] }) {
  const s = squash(code(signing));
  const problems = [];
  if (!s.includes('customer_master_key_spec = "ECC_NIST_P256"') || !s.includes('key_usage = "SIGN_VERIFY"')) {
    problems.push('each knowledge signer key must be a P-256 signing key (the API accepts P-256 public keys only)');
  }
  if (!/sid = "NobodyElseSigns"\s*effect = "Deny"\s*actions = \["kms:Sign"\][\s\S]*?test = "ArnNotEquals"\s*variable = "aws:PrincipalArn"\s*values = \[each\.value\]/.test(s)) {
    problems.push('the key policy must deny kms:Sign to every principal except that signer');
  }
  if (!/length\(var\.knowledge_signers\) >= 2/.test(s)) problems.push('knowledge_signers must refuse fewer than two signers');
  if (!/length\(distinct\(values\(var\.knowledge_signers\)\)\) == length\(var\.knowledge_signers\)/.test(s)) {
    problems.push('knowledge_signers must refuse one principal holding two signers');
  }
  if (
    !/KNOWLEDGE_SIGNER_KEYS = local\.knowledge_signer_keys\b/.test(s) ||
    !/: jsonencode\(\{ for id, key in data\.aws_kms_public_key\.knowledge_signer : id => key\.public_key_pem \}\)/.test(s) ||
    !/"ecdsa-p256-sha256" = key\.public_key_pem\s*"ml-dsa-65" = data\.aws_kms_public_key\.knowledge_signer_ml_dsa\[id\]\.public_key_pem/.test(s)
  ) {
    problems.push('KNOWLEDGE_SIGNER_KEYS must be built from the KMS public keys');
  }
  // Post-quantum plan, slice B: the ML-DSA-65 keys, off until the founder turns them on, with the same one-signer policy as the P-256 keys.
  const mlDsaKey = /resource "aws_kms_key" "knowledge_signer_ml_dsa" \{[\s\S]*?\n\}/.exec(s)?.[0] ?? '';
  if (!mlDsaKey.includes('customer_master_key_spec = "ML_DSA_65"') || !mlDsaKey.includes('key_usage = "SIGN_VERIFY"')) {
    problems.push('each ML-DSA signer key must be an ML-DSA-65 signing key');
  }
  if (!mlDsaKey.includes('policy = data.aws_iam_policy_document.knowledge_signer_key[each.key].json')) {
    problems.push('each ML-DSA signer key must have the same one-signer key policy as the P-256 key');
  }
  if (!mlDsaKey.includes('for_each = var.knowledge_signer_ml_dsa ? var.knowledge_signers : {}')) problems.push('the ML-DSA signer keys must exist only once knowledge_signer_ml_dsa is on');
  if (!/variable "knowledge_signer_ml_dsa" \{[^}]*type = bool\s*default = false/.test(s)) problems.push('knowledge_signer_ml_dsa must be off by default');
  if (!/condition = !var\.knowledge_signer_ml_dsa \|\| length\(var\.knowledge_signers\) > 0/.test(s)) {
    problems.push('knowledge_signer_ml_dsa must refuse to turn on before the signers are named');
  }
  if (!s.includes('name = "alias/${local.name}-knowledge-signer-${each.key}-ml-dsa"') || REVIEWER_ML_DSA_ALIAS !== `alias/telesphoros-staging-knowledge-signer-${REVIEWER_KEY_ID}-ml-dsa`) {
    problems.push('the ML-DSA key alias must be the one the release clinical review looks up (clinical-review.mjs)');
  }
  if (!/local\.synthetic_assessment_environment, local\.knowledge_signer_environment, local\.help_model_environment\)/.test(squash(code(compute)))) {
    problems.push('the API task must receive the knowledge signer environment');
  }
  // The keys and the API's copy of them go out in two plans: an INFRA plan may create the keys but never change a task definition, and an IMAGE
  // plan replaces the task definitions but never creates a key (scripts/staging/release/release-check.mjs). The switch keeps them apart, and the
  // one-flag modes SIGNER-KEYS-ON / -OFF turn it, so they must name the switch and the setting this file has.
  if (!new RegExp(`variable "${flag}" \\{`).test(s)) problems.push('the signer-keys release modes must set the switch Terraform reads (fence-vars.mjs)');
  if (!new RegExp(`\\b${setting} = local\\.knowledge_signer_keys\\b`).test(s)) {
    problems.push('the signer-keys release modes must check the setting Terraform writes (fence-plan.mjs SIGNER_KEYS_SETTING)');
  }
  if (!/knowledge_signer_environment = var\.knowledge_signer_keys_on_api && length\(var\.knowledge_signers\) > 0 \? \{/.test(s)) {
    problems.push('the API task gets KNOWLEDGE_SIGNER_KEYS only once knowledge_signer_keys_on_api is on');
  }
  if (!/variable "knowledge_signer_keys_on_api" \{[^}]*type = bool\s*default = false/.test(s)) problems.push('knowledge_signer_keys_on_api must be off by default');
  if (!/condition = !var\.knowledge_signer_keys_on_api \|\| length\(var\.knowledge_signers\) > 0/.test(s)) {
    problems.push('knowledge_signer_keys_on_api must refuse to turn on before the signers are named');
  }
  return problems;
}

test('the knowledge signing keys and their wiring hold every rule', () => {
  assert.deepEqual(knowledgeSigningProblems(files), []);
});

test('each rule fails on a copy that breaks it', () => {
  const broken = [
    [{ signing: files.signing.replace('ECC_NIST_P256', 'RSA_2048') }, 'P-256 signing key'],
    [{ signing: files.signing.replace('values   = [each.value]', 'values   = ["*"]') }, 'deny kms:Sign'],
    [{ signing: files.signing.replace('length(var.knowledge_signers) >= 2', 'length(var.knowledge_signers) >= 1') }, 'fewer than two'],
    [{ signing: files.signing.replace('length(distinct(values(var.knowledge_signers))) == length(var.knowledge_signers)', 'true') }, 'one principal'],
    [{ signing: files.signing.replace('id => key.public_key_pem', 'id => "pinned-in-repo"') }, 'built from the KMS public keys'],
    [{ compute: files.compute.replace(', local.knowledge_signer_environment, ', ', ') }, 'receive the knowledge signer environment'],
    [{ signing: files.signing.replace('var.knowledge_signer_keys_on_api && length(var.knowledge_signers) > 0 ?', 'length(var.knowledge_signers) > 0 ?') }, 'only once knowledge_signer_keys_on_api is on'],
    [{ signing: files.signing.replace(/(variable "knowledge_signer_keys_on_api" \{[^}]*default\s*=\s*)false/, '$1true') }, 'off by default'],
    [{ signing: files.signing.replace('!var.knowledge_signer_keys_on_api || length(var.knowledge_signers) > 0', 'true') }, 'before the signers are named'],
    [{ flag: 'knowledge_signer_keys_on' }, 'set the switch Terraform reads'],
    [{ setting: 'KNOWLEDGE_SIGNER_KEY' }, 'check the setting Terraform writes'],
    [{ setting: 'SIGNER_KEYS' }, 'check the setting Terraform writes'],
    [{ signing: files.signing.replace('"ml-dsa-65"         = data.aws_kms_public_key.knowledge_signer_ml_dsa[id]', '"ml-dsa-65"         = data.aws_kms_public_key.knowledge_signer[id]') }, 'built from the KMS public keys'],
    [{ signing: files.signing.replace('customer_master_key_spec = "ML_DSA_65"', 'customer_master_key_spec = "ML_DSA_44"') }, 'ML-DSA-65 signing key'],
    [{ signing: files.signing.replace(/(resource "aws_kms_key" "knowledge_signer_ml_dsa" \{[\s\S]*?policy\s*=\s*)data\.aws_iam_policy_document\.knowledge_signer_key\[each\.key\]\.json/, '$1"{}"') }, 'same one-signer key policy'],
    [{ signing: files.signing.replace('var.knowledge_signer_ml_dsa ? var.knowledge_signers : {}', 'var.knowledge_signers') }, 'only once knowledge_signer_ml_dsa is on'],
    [{ signing: files.signing.replace(/(variable "knowledge_signer_ml_dsa" \{[^}]*default\s*=\s*)false/, '$1true') }, 'knowledge_signer_ml_dsa must be off by default'],
    [{ signing: files.signing.replace('!var.knowledge_signer_ml_dsa || length(var.knowledge_signers) > 0', 'true') }, 'knowledge_signer_ml_dsa must refuse'],
    [{ signing: files.signing.replace('-knowledge-signer-${each.key}-ml-dsa"', '-knowledge-signer-${each.key}-pq"') }, 'the release clinical review looks up'],
  ];
  for (const [change, expected] of broken) {
    const problems = knowledgeSigningProblems({ ...files, ...change });
    assert.ok(
      problems.some((p) => p.includes(expected)),
      `${expected}: ${JSON.stringify(problems)}`,
    );
  }
});
