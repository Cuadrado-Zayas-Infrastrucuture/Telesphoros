// Guards for Help's model in synthetic staging (help-model.tf; spec 053 C4d). Imported by guard.test.mjs, so `pnpm test:infra` runs it. Like the
// other guards it reads Terraform TEXT, not what AWS does once applied. `helpModelProblems` returns what is wrong with copies of the texts (empty
// when nothing is); the tests run it on the real files and on deliberately broken copies, so every rule has been seen to fail.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HELP_SETTINGS } from '../../scripts/staging/release/fence-plan.mjs';
import { FLAGS } from '../../scripts/staging/release/fence-vars.mjs';

const dir = new URL('./', import.meta.url);
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const files = {
  help: read('./help-model.tf'),
  compute: read('./api-compute.tf'),
  allowlist: read('../../apps/ai-service/evals/help/profile-allowlist.json'),
  contracts: read('../../apps/ai-service/src/help/contracts.ts'),
  route: read('../../apps/backend/src/help/help.module.ts'),
};
/** Every other Terraform file in the root: Help's grant must be named nowhere else. */
const others = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.tf') && f !== 'help-model.tf').map((f) => [f, read(`./${f}`)]));

const squash = (s) => s.replace(/[ \t]+/g, ' ');
const code = (text) => text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
/** JSON with every object's keys sorted, so the same values compare equal whatever order they were written in. */
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => p.localeCompare(q))) : x));

function blocks(text, header) {
  const found = [];
  const re = new RegExp(header, 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let depth = 0;
    let i = text.indexOf('{', m.index);
    const start = i;
    for (; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}' && --depth === 0) break;
    }
    found.push(text.slice(start, i + 1));
  }
  return found;
}

/** The value of each local `name = "literal"` in TEXT. */
const literal = (text, name) => new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"\\s*$`, 'm').exec(text)?.[1];

/** Help's settings as help-model.tf writes them, each expression resolved the way Terraform would (the allowlist from the file it reads). */
export function writtenSettings(text, allowlist) {
  const body = /help_model_environment = \{ for name, value in \{\n([\s\S]*?)\n \} : name => value if local\.synthetic && var\.help_model_enabled \}/.exec(squash(code(text)))?.[1];
  if (body === undefined) return null;
  const out = {};
  for (const line of body.split('\n')) {
    const m = /^\s*([A-Z_]+) = (.+?)\s*$/.exec(line);
    if (!m) return null;
    const [, name, expr] = m;
    if (/^"[^"]*"$/.test(expr)) out[name] = expr.slice(1, -1);
    else if (/^local\.[a-z_]+$/.test(expr)) out[name] = literal(code(text), expr.slice('local.'.length));
    else if (expr === 'jsonencode(local.help_model_allowlist)') out[name] = JSON.stringify(JSON.parse(allowlist));
    else return null;
  }
  return out;
}

export function helpModelProblems({ help, compute, allowlist, contracts, route } = files, rest = others) {
  const problems = [];
  const need = (ok, why) => ok || problems.push(why);
  const t = squash(code(help));
  const one = (header) => blocks(t, header)[0] ?? '';
  const has = (text, s) => text.includes(squash(s));

  // The switch: off by default, synthetic profile only, the variable the release modes set.
  const variable = one('variable "help_model_enabled"');
  need(has(variable, 'type = bool') && has(variable, 'default = false'), 'help_model_enabled must be a boolean that defaults to false');
  need(has(variable, 'condition = !var.help_model_enabled || local.synthetic'), 'help_model_enabled must be refused outside the synthetic profile');
  need(FLAGS['HELP-ON']?.[0] === 'help_model_enabled' && FLAGS['HELP-OFF']?.[0] === 'help_model_enabled', 'the HELP-ON and HELP-OFF modes must set the variable Terraform reads (fence-vars.mjs)');

  // The settings: one map, all seven together, only with the switch on in the synthetic profile, and exactly what the release check expects.
  const written = writtenSettings(help, allowlist);
  need(written !== null, 'help_model_environment must be one map of literals, the pinned locals and the committed allowlist, present only with local.synthetic && var.help_model_enabled');
  if (written) {
    const comparable = (s) => ({ ...s, HELP_MODEL_PROFILE_ALLOWLIST: s.HELP_MODEL_PROFILE_ALLOWLIST && JSON.parse(s.HELP_MODEL_PROFILE_ALLOWLIST) });
    need(JSON.stringify(Object.keys(written).sort()) === JSON.stringify(Object.keys(HELP_SETTINGS).sort()), 'help-model.tf must write exactly the seven settings the release check expects (fence-plan.mjs HELP_SETTINGS)');
    need(canon(comparable(written)) === canon(comparable(HELP_SETTINGS)), 'each setting help-model.tf writes must have the value the release check expects (fence-plan.mjs HELP_SETTINGS)');
  }
  need(/help_model_allowlist = jsondecode\(file\("\$\{path\.module\}\/\.\.\/\.\.\/apps\/ai-service\/evals\/help\/profile-allowlist\.json"\)\)/.test(t), "the allowlist must be read from the founder's committed entry, so the two cannot differ");
  const entry = JSON.parse(allowlist);
  need(literal(code(help), 'help_model_profile') === entry.profileId, 'the pinned model must be the profile the founder recorded');
  need(literal(code(help), 'help_model_region') === 'us-east-2', 'Help may call its model in us-east-2 only (FR-016)');
  need(Array.isArray(entry.destinationRegions) && entry.destinationRegions.length > 0 && entry.destinationRegions.every((r) => entry.organizationPolicy?.[r] === 'allowed') && entry.baaAndResidencyCover === true,
    "the founder's entry must name each destination region as allowed, with the BAA and residency cover");
  need(has(compute, '}, local.issuer_client_environment, local.synthetic_assessment_environment, local.knowledge_signer_environment, local.help_model_environment)'), 'the API environment must merge help_model_environment');
  need(!/HELP_MODEL|PGX_CLINICAL_HOLD_LIFTED/.test(code(compute)) && !/bedrock/i.test(code(compute)), "api-compute.tf must not type Help's settings or a Bedrock grant: help-model.tf holds them");

  // The permission: one policy, two statements, InvokeModel only, the profile in us-east-2 and the model only through it.
  const doc = one('data "aws_iam_policy_document" "api_help_model"');
  const statements = blocks(doc, 'statement \\{');
  need(statements.length === 2, "Help's policy must hold exactly two statements");
  const [profile, model] = statements;
  need(has(profile ?? '', 'actions = ["bedrock:InvokeModel"]') && has(profile ?? '', 'resources = [local.help_model_profile_arn]') && !/condition/.test(profile ?? ''), 'the first statement allows InvokeModel on the profile and nothing else');
  need(has(model ?? '', 'actions = ["bedrock:InvokeModel"]') && has(model ?? '', 'resources = [for region in local.help_model_allowlist.destinationRegions : "arn:aws:bedrock:${region}::foundation-model/${local.help_model_foundation}"]'),
    "the second statement allows InvokeModel on the profile's model in each destination region the founder recorded");
  need(has(model ?? '', 'test = "StringEquals"\n variable = "bedrock:InferenceProfileArn"\n values = [local.help_model_profile_arn]'), 'the model may be called only through the pinned profile');
  need(!/\*/.test(doc) && !/NotAction|not_actions|not_resources|InvokeModelWithResponseStream/.test(doc), "Help's policy has no wildcard, no negation and no streaming");
  need(has(t, 'help_model_profile_arn = "arn:aws:bedrock:${local.help_model_region}:${local.audit_account_id}:inference-profile/${local.help_model_profile}"'), "the profile's ARN is in this account and Help's region");
  need(has(t, 'help_model_foundation = trimprefix(local.help_model_profile, "us.")'), "the model is the profile's own");
  need(has(t, 'help_model_count = local.api_count == 1 && local.synthetic && var.help_model_enabled ? 1 : 0'), "the grant exists only with the switch on in the synthetic profile");
  const policy = one('resource "aws_iam_policy" "api_help_model"');
  need(has(policy, 'count = local.help_model_count') && has(policy, 'name = "${local.name}-api-help-model"') && has(policy, 'policy = data.aws_iam_policy_document.api_help_model.json'), "Help's policy must be counted by the switch and hold that document");
  const attach = one('resource "aws_iam_role_policy_attachment" "api_help_model"');
  need(has(attach, 'count = local.help_model_count') && has(attach, 'role = aws_iam_role.api_task[0].name') && has(attach, 'policy_arn = aws_iam_policy.api_help_model[0].arn'), "Help's policy must be attached to the API task role, with the switch");
  need((t.match(/aws_iam_policy\.api_help_model\[0\]\.arn/g) ?? []).length === 1, "Help's policy must be attached once");
  for (const [name, text] of Object.entries(rest)) {
    need(!/bedrock|api_help_model/.test(code(text)), `${name} must not grant Bedrock or attach Help's policy: help-model.tf alone does`);
  }

  // The monitor: two filters on the receipt line's codes, two alarms, present whether the switch is on or off.
  need(has(t, 'help_monitor_count = local.api_count == 1 && local.synthetic ? 1 : 0'), 'the monitor must exist in the synthetic profile with API hosting on, switch or no switch');
  const answers = one('resource "aws_cloudwatch_log_metric_filter" "api_help_answers"');
  need(has(answers, 'count = local.help_monitor_count') && has(answers, 'log_group_name = aws_cloudwatch_log_group.api[0].name') && has(answers, 'pattern = "{ $.event = \\"help-answer\\" }"') &&
    has(answers, 'name = "HelpAnswers"') && has(answers, 'dimensions = { outcome = "$.outcome" }'), 'HelpAnswers must count every receipt line in the API log group by outcome');
  const withheld = one('resource "aws_cloudwatch_log_metric_filter" "api_help_withheld"');
  need(has(withheld, 'count = local.help_monitor_count') && has(withheld, 'log_group_name = aws_cloudwatch_log_group.api[0].name') && has(withheld, 'pattern = "{ $.event = \\"help-answer\\" && $.outcome = \\"curated\\" }"') &&
    has(withheld, 'name = "HelpWithheld"') && has(withheld, 'dimensions = { reason = "$.reason" }'), 'HelpWithheld must count the curated answers by reason');
  const errors = one('resource "aws_cloudwatch_metric_alarm" "api_help_model_errors"');
  need(has(errors, 'alarm_name = "${local.name}-help-model-errors"') && has(errors, 'threshold = 3') && has(errors, 'comparison_operator = "GreaterThanOrEqualToThreshold"') &&
    has(errors, 'expression = "FILL(model, 0) + FILL(deadline, 0)"') && has(errors, 'dimensions = { reason = "MODEL_ERROR" }') && has(errors, 'dimensions = { reason = "DEADLINE" }') &&
    (errors.match(/period = 300/g) ?? []).length === 2 && has(errors, 'treat_missing_data = "notBreaching"') && has(errors, 'alarm_actions = [aws_sns_topic.audit_alarms.arn]'),
  'help-model-errors must raise on 3 or more model errors and deadlines in 5 minutes, and an idle Help is not breaching (C4d-D3)');
  const capError = one('resource "aws_cloudwatch_metric_alarm" "api_help_cap_error"');
  need(has(capError, 'alarm_name = "${local.name}-help-cap-error"') && has(capError, 'metric_name = "HelpWithheld"') && has(capError, 'dimensions = { reason = "CAP_ERROR" }') &&
    has(capError, 'threshold = 1') && has(capError, 'period = 300') && has(capError, 'treat_missing_data = "notBreaching"') && has(capError, 'alarm_actions = [aws_sns_topic.audit_alarms.arn]'),
  'help-cap-error must raise on any CAP_ERROR (C4d-D3)');
  need(!/OVER_CAP/.test(t), 'OVER_CAP is the caps working: counted, not alarmed');
  need((t.match(/resource "aws_cloudwatch_metric_alarm"/g) ?? []).length === 2, 'Help adds exactly two alarms (staging goes from 44 to 46)');
  // The line the filters read: the route logs `event` and spreads the receipt, whose `outcome` and `reason` are the codes above.
  need(/event: 'help-answer', tenantId: principal\.tenantId, \.\.\.receipt \}/.test(route), "the route must log the receipt with a top-level event 'help-answer' (help.module.ts)");
  need(/outcome: 'model' \| 'curated';/.test(contracts) && /reason: HelpReason \| null;/.test(contracts), "the receipt must keep outcome and reason at its top level (contracts.ts)");
  for (const reason of ['MODEL_ERROR', 'DEADLINE', 'CAP_ERROR']) need(new RegExp(`HELP_REASONS = \\[[^\\]]*'${reason}'`).test(contracts), `the alarms read the reason ${reason}, which HELP_REASONS must still name`);

  // The budget (C4d-D2): $10 a month of Bedrock, emailed like the account budget.
  const budget = one('resource "aws_budgets_budget" "help_model"');
  need(/ help_budget_usd = 10\n/.test(t) && has(budget, 'limit_amount = format("%.2f", local.help_budget_usd)') && has(budget, 'count = local.help_monitor_count'), 'the Bedrock budget is $10 a month (C4d-D2), with the monitor');
  need(has(budget, 'budget_type = "COST"') && has(budget, 'time_unit = "MONTHLY"') && has(budget, 'limit_unit = "USD"'), 'a monthly cost budget in US dollars');
  need(has(budget, 'cost_filter {\n name = "Service"\n values = ["Amazon Bedrock"]\n }'), 'the budget measures Amazon Bedrock only');
  need(has(budget, 'for_each = [80, 100]') && has(budget, 'notification_type = "ACTUAL"') && has(budget, 'threshold = 100\n threshold_type = "PERCENTAGE"\n notification_type = "FORECASTED"'), 'alerts at 80% and 100% of actual spend and 100% of forecast');
  const subscribers = [...budget.matchAll(/subscriber_email_addresses = (\[[^\]]*\])/g)].map((m) => m[1]);
  need(subscribers.length === 2 && subscribers.every((s) => s === '[var.alarm_email]') && !/subscriber_sns_topic_arns/.test(budget), 'every alert goes to alarm_email, never to the encrypted alarm topic');
  return problems;
}

test("Help's model switch, grant, monitor and budget hold every rule (and the scan found the files: a floor)", () => {
  assert.ok(files.help.includes('variable "help_model_enabled"') && Object.keys(others).length >= 20 && others['api-compute.tf']?.includes('resource "aws_iam_role" "api_task"'));
  assert.deepEqual(helpModelProblems(), []);
});

test('the help model guard reports each way the text could be weakened (controls)', () => {
  const change = (key, from, to) => {
    assert.ok(files[key].includes(from), `the control must match the real ${key} text: ${from.slice(0, 70)}`);
    return { ...files, [key]: files[key].replace(from, to) };
  };
  const cases = [
    ['on by default', change('help', 'default     = false', 'default     = true'), /defaults to false/],
    ['allowed in production', change('help', 'condition     = !var.help_model_enabled || local.synthetic', 'condition     = true'), /outside the synthetic profile/],
    ['a setting present without the switch', change('help', '} : name => value if local.synthetic && var.help_model_enabled }', '} : name => value if local.synthetic }'), /one map/],
    ['a changed cap', change('help', 'HELP_MODEL_TENANT_DAILY_CAP  = "50"', 'HELP_MODEL_TENANT_DAILY_CAP  = "500"'), /value the release check expects/],
    ['the hold left in place', change('help', 'PGX_CLINICAL_HOLD_LIFTED     = "true"', 'PGX_CLINICAL_HOLD_LIFTED     = "false"'), /value the release check expects/],
    ['an eighth setting', change('help', '    HELP_MODEL_FLEET_MONTHLY_CAP = "1000"\n', '    HELP_MODEL_FLEET_MONTHLY_CAP = "1000"\n    HELP_MODEL_DEBUG             = "on"\n'), /exactly the seven settings/],
    ['the allowlist typed instead of read', change('help', 'jsondecode(file("${path.module}/../../apps/ai-service/evals/help/profile-allowlist.json"))', '{ profileId = "x" }'), /committed entry/],
    ['another model pinned', change('help', 'help_model_profile    = "us.anthropic.claude-haiku-4-5-20251001-v1:0"', 'help_model_profile    = "us.anthropic.claude-opus-4-1-20250805-v1:0"'), /profile the founder recorded/],
    ['another region', change('help', 'help_model_region     = "us-east-2"', 'help_model_region     = "us-west-2"'), /us-east-2 only/],
    ['a region the founder did not allow', change('allowlist', '"us-west-2": "allowed"', '"us-west-2": "denied"'), /each destination region as allowed/],
    ['the settings never merged', change('compute', ', local.knowledge_signer_environment, local.help_model_environment)', ', local.knowledge_signer_environment)'), /merge help_model_environment/],
    ['a setting typed in api-compute.tf', change('compute', '    TRUST_PROXY_HOPS                  = "1"\n', '    TRUST_PROXY_HOPS                  = "1"\n    HELP_MODEL                        = "enabled"\n'), /must not type Help's settings/],
    ['a streaming action', change('help', 'actions   = ["bedrock:InvokeModel"]\n    resources = [local.help_model_profile_arn]', 'actions   = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]\n    resources = [local.help_model_profile_arn]'), /InvokeModel on the profile/],
    ['every Bedrock action', change('help', 'actions   = ["bedrock:InvokeModel"]\n    resources = [for region', 'actions   = ["bedrock:*"]\n    resources = [for region'), /wildcard|each destination region/],
    ['the model without the profile condition', change('help', '      test     = "StringEquals"', '      test     = "StringLike"'), /only through the pinned profile/],
    ['a third statement', change('help', '  # The profile itself, in the one region Help may call.\n', '  statement {\n    actions   = ["s3:GetObject"]\n    resources = [local.help_model_profile_arn]\n  }\n'), /exactly two statements/],
    ['the grant without the switch', change('help', 'help_model_count       = local.api_count == 1 && local.synthetic && var.help_model_enabled ? 1 : 0', 'help_model_count       = local.api_count'), /only with the switch on/],
    ['the policy on the worker', change('help', 'role       = aws_iam_role.api_task[0].name', 'role       = aws_iam_role.worker_task[0].name'), /attached to the API task role/],
    ['the monitor only with the switch', change('help', 'help_monitor_count = local.api_count == 1 && local.synthetic ? 1 : 0', 'help_monitor_count = local.help_model_count'), /switch or no switch/],
    ['a filter on a nested field', change('help', 'pattern        = "{ $.event = \\"help-answer\\" }"', 'pattern        = "{ $.data.event = \\"help-answer\\" }"'), /HelpAnswers must count/],
    ['withheld counted without its reason', change('help', 'dimensions = { reason = "$.reason" }', 'dimensions = { outcome = "$.outcome" }'), /HelpWithheld must count/],
    ['errors alarmed on the first one', change('help', 'threshold           = 3', 'threshold           = 1'), /3 or more/],
    ['deadlines not counted', change('help', 'expression  = "FILL(model, 0) + FILL(deadline, 0)"', 'expression  = "FILL(model, 0)"'), /3 or more/],
    ['an idle Help alarming', change('help', 'treat_missing_data  = "notBreaching"\n  alarm_actions       = [aws_sns_topic.audit_alarms.arn]\n  ok_actions          = [aws_sns_topic.audit_alarms.arn]\n  depends_on          = [aws_cloudwatch_log_metric_filter.api_help_withheld]\n\n  metric_query', 'treat_missing_data  = "breaching"\n  alarm_actions       = [aws_sns_topic.audit_alarms.arn]\n  ok_actions          = [aws_sns_topic.audit_alarms.arn]\n  depends_on          = [aws_cloudwatch_log_metric_filter.api_help_withheld]\n\n  metric_query'), /idle Help/],
    ['the cap error alarm on another reason', change('help', 'dimensions          = { reason = "CAP_ERROR" }', 'dimensions          = { reason = "OVER_CAP" }'), /any CAP_ERROR|counted, not alarmed/],
    ['the route logging the receipt nested', change('route', '...receipt }', 'receipt }'), /top-level event/],
    ['the receipt losing its outcome', change('contracts', "outcome: 'model' | 'curated';", "result: 'model' | 'curated';"), /outcome and reason/],
    ['a $100 budget', change('help', 'help_budget_usd    = 10', 'help_budget_usd    = 100'), /\$10 a month/],
    ['a budget for the whole account', change('help', 'values = ["Amazon Bedrock"]', 'values = ["Amazon Elastic Compute Cloud - Compute"]'), /Amazon Bedrock only/],
    ['no forecast alert', change('help', 'notification_type          = "FORECASTED"', 'notification_type          = "ACTUAL"'), /forecast/],
    ['alerts to the encrypted topic', change('help', '    subscriber_email_addresses = [var.alarm_email]\n  }\n}', '    subscriber_email_addresses = [var.alarm_email]\n    subscriber_sns_topic_arns  = [aws_sns_topic.audit_alarms.arn]\n  }\n}'), /alarm_email/],
  ];
  for (const [why, broken, expected] of cases) {
    const found = helpModelProblems(broken);
    assert.ok(found.some((p) => expected.test(p)), `${why}: expected ${expected}, got ${JSON.stringify(found)}`);
  }
  const elsewhere = helpModelProblems(files, { ...others, 'worker.tf': `${others['worker.tf']}\nresource "aws_iam_role_policy_attachment" "worker_help" {\n  role       = aws_iam_role.worker_task[0].name\n  policy_arn = aws_iam_policy.api_help_model[0].arn\n}\n` });
  assert.ok(elsewhere.some((p) => /worker\.tf must not grant Bedrock/.test(p)), 'the worker given the policy is refused');
});
