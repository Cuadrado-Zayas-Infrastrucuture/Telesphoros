# Help's model in synthetic staging (spec 053 C4d; specs/053-help-chat/plan-slice-c4d.md). help-model.guard.test.mjs keeps these rules.
#
# Two parts:
# - The switch, help_model_enabled (off by default, synthetic profile only). On, it gives the API task Help's seven settings (the model, its
#   region, the founder's FR-016 entry, the two caps, and the clinical hold lifted: founder decision C4d-D1) and gives the API task role one
#   policy that may call the pinned model through its geographic profile and nothing else. Off, neither exists. The one-flag release modes
#   HELP-ON and HELP-OFF turn it (scripts/staging/release/fence-plan.mjs checks those plans by content).
# - The monitor, present whether the switch is on or off: two metric filters reading the codes of the `help-answer` receipt line (it carries
#   no question or answer text), two alarms, and a Bedrock budget.
#
# Switched on, the model is still not called until an article is signed by two pharmacists: every Help article is a draft today (HC-D4).

variable "help_model_enabled" {
  description = "Turns on Help's model answers (spec 053 C4d) in the staged synthetic environment: Help's settings in the API task, the clinical hold lifted for it, and the API task role allowed to call the pinned model. Synthetic data only. Refused unless deployment_profile = \"synthetic\". False leaves the task environment and the role exactly as they were."
  type        = bool
  default     = false
  validation {
    condition     = !var.help_model_enabled || local.synthetic
    error_message = "help_model_enabled needs deployment_profile = \"synthetic\": production waits for the BAA and every condition of help-lane.md section 6."
  }
}

locals {
  # The pinned model (spec 053 C4a2, pinned 2026-12-02): a geographic profile in us-east-2 that routes each call to one of its destination regions.
  # The founder's FR-016 entry for it is committed once, in apps/ai-service; the task gets that file's content, so the two cannot differ.
  help_model_allowlist  = jsondecode(file("${path.module}/../../apps/ai-service/evals/help/profile-allowlist.json"))
  help_model_profile    = "us.anthropic.claude-haiku-4-5-20251001-v1:0"
  help_model_region     = "us-east-2"
  help_model_foundation = trimprefix(local.help_model_profile, "us.")

  # Help's settings, all together or not at all: config/env.ts refuses Help's model settings while HELP_MODEL is off, and refuses HELP_MODEL
  # without them. Present only in the synthetic profile with the variable on (the variable's validation already refuses the other profile; this
  # is the second layer). None is a secret.
  help_model_environment = { for name, value in {
    HELP_MODEL                   = "enabled"
    HELP_MODEL_ID                = local.help_model_profile
    HELP_MODEL_REGION            = local.help_model_region
    HELP_MODEL_PROFILE_ALLOWLIST = jsonencode(local.help_model_allowlist)
    HELP_MODEL_TENANT_DAILY_CAP  = "50"
    HELP_MODEL_FLEET_MONTHLY_CAP = "1000"
    PGX_CLINICAL_HOLD_LIFTED     = "true"
  } : name => value if local.synthetic && var.help_model_enabled }

  help_model_count       = local.api_count == 1 && local.synthetic && var.help_model_enabled ? 1 : 0
  help_model_profile_arn = "arn:aws:bedrock:${local.help_model_region}:${local.audit_account_id}:inference-profile/${local.help_model_profile}"

  # The monitor: in the synthetic profile with API hosting on, whether or not the switch is.
  help_monitor_count = local.api_count == 1 && local.synthetic ? 1 : 0
  help_budget_usd    = 10
}

# ------------------------------------------------------------------------------------------------
# The permission: only while the switch is on, on the API task role only (never the worker or the issuer).
# ------------------------------------------------------------------------------------------------
data "aws_iam_policy_document" "api_help_model" {
  # The profile itself, in the one region Help may call.
  statement {
    sid       = "HelpModelProfile"
    actions   = ["bedrock:InvokeModel"]
    resources = [local.help_model_profile_arn]
  }
  # The model in each region the profile routes to, and only through that profile: the role cannot call the model directly.
  statement {
    sid       = "HelpModelThroughProfile"
    actions   = ["bedrock:InvokeModel"]
    resources = [for region in local.help_model_allowlist.destinationRegions : "arn:aws:bedrock:${region}::foundation-model/${local.help_model_foundation}"]
    condition {
      test     = "StringEquals"
      variable = "bedrock:InferenceProfileArn"
      values   = [local.help_model_profile_arn]
    }
  }
}

resource "aws_iam_policy" "api_help_model" {
  count       = local.help_model_count
  name        = "${local.name}-api-help-model"
  description = "Help's pinned model through its geographic profile, for the Telesphoros API (spec 053 C4d)."
  policy      = data.aws_iam_policy_document.api_help_model.json
}

resource "aws_iam_role_policy_attachment" "api_help_model" {
  count      = local.help_model_count
  role       = aws_iam_role.api_task[0].name
  policy_arn = aws_iam_policy.api_help_model[0].arn
}

# ------------------------------------------------------------------------------------------------
# The monitor. The backend writes one `help-answer` line per question as JSON with top-level `event`, `outcome` and `reason` fields
# (apps/backend/src/help/help.module.ts; a test there keeps that shape). Codes only: the line carries no question or answer text.
# ------------------------------------------------------------------------------------------------
resource "aws_cloudwatch_log_metric_filter" "api_help_answers" {
  count          = local.help_monitor_count
  name           = "${local.name}-api-help-answers"
  log_group_name = aws_cloudwatch_log_group.api[0].name
  pattern        = "{ $.event = \"help-answer\" }"
  metric_transformation {
    name       = "HelpAnswers"
    namespace  = local.api_metrics
    value      = "1"
    dimensions = { outcome = "$.outcome" }
  }
}

resource "aws_cloudwatch_log_metric_filter" "api_help_withheld" {
  count          = local.help_monitor_count
  name           = "${local.name}-api-help-withheld"
  log_group_name = aws_cloudwatch_log_group.api[0].name
  pattern        = "{ $.event = \"help-answer\" && $.outcome = \"curated\" }"
  metric_transformation {
    name       = "HelpWithheld"
    namespace  = local.api_metrics
    value      = "1"
    dimensions = { reason = "$.reason" }
  }
}

# The model failed or ran out of time three times in five minutes (C4d-D3). Each person got the curated answer; the switch, the role's
# permission or Bedrock itself may be wrong. HELP-OFF is the way back: docs/ops/help-model-switch.md.
resource "aws_cloudwatch_metric_alarm" "api_help_model_errors" {
  count               = local.help_monitor_count
  alarm_name          = "${local.name}-help-model-errors"
  alarm_description   = "Help's model failed (MODEL_ERROR) or ran out of time (DEADLINE) 3 or more times in 5 minutes. Each person got the curated answer. Read docs/ops/help-model-switch.md; HELP-OFF is the way back."
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 1
  threshold           = 3
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.audit_alarms.arn]
  ok_actions          = [aws_sns_topic.audit_alarms.arn]
  depends_on          = [aws_cloudwatch_log_metric_filter.api_help_withheld]

  metric_query {
    id          = "errors"
    expression  = "FILL(model, 0) + FILL(deadline, 0)"
    label       = "Help model errors and deadlines"
    return_data = true
  }
  metric_query {
    id = "model"
    metric {
      namespace   = local.api_metrics
      metric_name = "HelpWithheld"
      dimensions  = { reason = "MODEL_ERROR" }
      period      = 300
      stat        = "Sum"
    }
  }
  metric_query {
    id = "deadline"
    metric {
      namespace   = local.api_metrics
      metric_name = "HelpWithheld"
      dimensions  = { reason = "DEADLINE" }
      period      = 300
      stat        = "Sum"
    }
  }
}

# The caps could not be read (CAP_ERROR): the person got the curated answer, and the caps' table or its connection needs a look. OVER_CAP is
# counted, not alarmed: it is the caps working.
resource "aws_cloudwatch_metric_alarm" "api_help_cap_error" {
  count               = local.help_monitor_count
  alarm_name          = "${local.name}-help-cap-error"
  alarm_description   = "Help could not read its caps (CAP_ERROR) and gave the curated answer. Read docs/ops/help-model-switch.md."
  namespace           = local.api_metrics
  metric_name         = "HelpWithheld"
  dimensions          = { reason = "CAP_ERROR" }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.audit_alarms.arn]
  ok_actions          = [aws_sns_topic.audit_alarms.arn]
  depends_on          = [aws_cloudwatch_log_metric_filter.api_help_withheld]
}

# Bedrock's spend, in money (C4d-D2). The fleet cap is what bounds spend; this shows a wrong cap or a price surprise, up to a day late. Like
# the account budget (budget.tf) it emails alarm_email directly: the alarm topic's key is not granted to Budgets.
resource "aws_budgets_budget" "help_model" {
  count        = local.help_monitor_count
  name         = "${local.name}-help-model-bedrock"
  budget_type  = "COST"
  time_unit    = "MONTHLY"
  limit_amount = format("%.2f", local.help_budget_usd)
  limit_unit   = "USD"

  cost_filter {
    name   = "Service"
    values = ["Amazon Bedrock"]
  }

  dynamic "notification" {
    for_each = [80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alarm_email]
    }
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alarm_email]
  }
}
