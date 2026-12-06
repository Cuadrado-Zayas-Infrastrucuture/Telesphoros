// Check 8 of verify.sh (spec 053 C4d): Help's model settings in the running API task definition, and Help's policy on the API task role, are
// present exactly when current.tfvars switches help_model_enabled on. Read-only; prints names and reasons, never a setting's value.
//   node help-verify.mjs TASKDEF_JSON present|absent ATTACHED_POLICY_NAMES_JSON
// TASKDEF_JSON is `aws ecs describe-task-definition --output json`; ATTACHED_POLICY_NAMES_JSON is the JSON list of policy names
// `aws iam list-attached-role-policies --role-name telesphoros-staging-api-task --query 'AttachedPolicies[].PolicyName' --output json` prints.
import { readFileSync } from 'node:fs';
import { isMain } from '../is-main.mjs';
import { HELP_POLICY, HELP_SETTINGS } from './fence-plan.mjs';

/** Each reason the container and the role are not as current.tfvars says; empty when they are. */
export function helpTaskProblems(container, on, attached) {
  const problems = [];
  const env = Array.isArray(container?.environment) ? container.environment : [];
  for (const [name, value] of Object.entries(HELP_SETTINGS)) {
    const hits = env.filter((e) => e.name === name);
    if (on) {
      const same = hits.length === 1 && (name === 'HELP_MODEL_PROFILE_ALLOWLIST' ? sameJson(hits[0].value, value) : hits[0].value === value);
      if (!same) problems.push(`${name} is not exactly the value help-model.tf writes`);
    } else if (hits.length) problems.push(`${name} is set, but current.tfvars switches Help's model off`);
    if ((container?.secrets ?? []).some((s) => s.name === name)) problems.push(`${name} is also a secret`);
  }
  if ((container?.environmentFiles ?? []).length) problems.push("an environment file could override Help's settings");
  if (!Array.isArray(attached) || !attached.every((n) => typeof n === 'string')) problems.push("the API task role's attached policies could not be read");
  else {
    const has = attached.filter((n) => n === HELP_POLICY.name).length;
    if (on && has !== 1) problems.push(`the API task role does not carry ${HELP_POLICY.name}`);
    if (!on && has) problems.push(`the API task role still carries ${HELP_POLICY.name}, but current.tfvars switches Help's model off`);
  }
  return problems;
}

function sameJson(text, expected) {
  try { return JSON.stringify(sorted(JSON.parse(text))) === JSON.stringify(sorted(JSON.parse(expected))); } catch { return false; }
}
const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

if (isMain(import.meta.url)) {
  const [taskdef, want, attachedFile] = process.argv.slice(2);
  let problems;
  try {
    if (!['present', 'absent'].includes(want)) throw new Error();
    const container = JSON.parse(readFileSync(taskdef, 'utf8')).taskDefinition.containerDefinitions[0];
    const attached = JSON.parse(readFileSync(attachedFile, 'utf8'));
    problems = helpTaskProblems(container, want === 'present', attached);
  } catch {
    problems = ['the task definition or the attached policies could not be read'];
  }
  console.log(problems.length ? problems.join('; ') : '   as expected');
  process.exitCode = problems.length ? 1 : 0;
}
