# Help's model switch (spec 053 C3b, C4b, C4d)

Date: 2026-12-06. Synthetic data only. **C4d lets the founder switch Help's model on in synthetic staging (`HELP-ON`); nothing has been planned or
applied yet.** Production stays refused. Plans: [plan-slice-c3.md](../../specs/053-help-chat/plan-slice-c3.md),
[plan-slice-c4d.md](../../specs/053-help-chat/plan-slice-c4d.md); the lane: [help-lane.md](../../specs/003-llm-harness/help-lane.md).

## What it is

`HELP_MODEL` is a setting of the API, `disabled` by default. It opens one route, `POST /api/v1/help/answer`, which sends a person's Help question, the screen they
are on, and their roles from their session to the help lane in `apps/ai-service`. The lane answers with a model answer that passed every check, or with exactly the
curated answer the AI assistance page (once the Help drawer; spec 053 C1b) already shows.

| | While `disabled` (today, everywhere; in synthetic staging until `HELP-ON`) |
| --- | --- |
| The route | Answers 401 without sign-in, 403 without a role, and then 503 with the reason `HELP_MODEL_OFF`, before the body is read |
| The AI assistance page | Answers from the curated articles in the browser. It calls the route only when the curated answer is a good match with an article signed by two pharmacists, in English (spec 053 C4c); every article is a draft today, so it never does. A 503 or any other failure shows the curated answer, with no error |
| The caps | Not consulted |

## What turns it on (spec 053 C4b)

The backend builds Help's model (the Bedrock adapter, spec 053 C4a) only when **both** hold:

| Switch | Read by | Lifts when |
| --- | --- | --- |
| `HELP_MODEL` | `apps/backend/src/config/env.ts` | `enabled`, with `HELP_MODEL_ID` (the pinned model), `HELP_MODEL_REGION=us-east-2`, both caps above 0, and for a geographic profile the founder's FR-016 entry in `HELP_MODEL_PROFILE_ALLOWLIST`. Configuration refuses any other combination, and any of these settings while the switch is off |
| `PGX_CLINICAL_HOLD_LIFTED` | `apps/backend/src/help/clinical-hold.ts`, its one reader | exactly `true` (founder decision 2026-12-01: the clinical hold governs Help's model too) |

With either one off, nothing is built and the route answers 503 `HELP_MODEL_OFF`, as before. Nothing calls AWS until the first question a model may
answer.

## The model (spec 053 C4a2)

Pinned by the founder on 2026-12-02 (`specs/053-help-chat/plan-slice-c4a2.md`, C4a2-D1 as revised): Claude Haiku 4.5, which Bedrock offers in
`us-east-2` only through a geographic inference profile. It met the live run's thresholds, and the founder reviewed its answers
(`docs/verification/help-lane-thresholds.md`, run 3). The newest Haiku-class model was chosen first, but the account has not been granted it; it
can replace this one later with a re-pin and its own live run. Its undated id stays listed in the pinned-id rule for that.

| Setting | Value |
| --- | --- |
| `HELP_MODEL_ID` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` (the profile; a dated, versioned id) |
| `HELP_MODEL_REGION` | `us-east-2` (the profile then routes each call to `us-east-1`, `us-east-2` or `us-west-2`) |
| `HELP_MODEL_PROFILE_ALLOWLIST` | the founder's FR-016 entry, recorded 2026-12-02, as committed in `apps/ai-service/evals/help/profile-allowlist.json` |

The entry, as recorded: the three destination regions, each allowed by the organization's policies, and the BAA and the US-residency claim covering
them. A `global.*` profile is always refused. Each call sends the prompt, the output budget and one fixed field that turns the model's thinking off; no
sampling value, system prompt or tool.

Prices: to be copied here from the Bedrock console by the founder (Bedrock's regional profiles cost about 10% more than its global ones). For the
order of magnitude only, Anthropic's own list price for this model is $1 per million input tokens and $5 per million output tokens; at C4-D2's
fleet cap of 1,000 answers a month, at a few thousand tokens each, that is a few dollars a month.

## Turning it on in synthetic staging (spec 053 C4d)

`infrastructure/terraform/help-model.tf` holds one switch, `help_model_enabled` (false by default). Its validation refuses it unless
`deployment_profile = "synthetic"`, so a production definition cannot turn it on. On, it gives the API task seven settings, all together:

| Setting | Value |
| --- | --- |
| `HELP_MODEL` | `enabled` |
| `HELP_MODEL_ID` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` |
| `HELP_MODEL_REGION` | `us-east-2` |
| `HELP_MODEL_PROFILE_ALLOWLIST` | the content of `apps/ai-service/evals/help/profile-allowlist.json`, read by Terraform from that file |
| `HELP_MODEL_TENANT_DAILY_CAP` | `50` (C4-D2) |
| `HELP_MODEL_FLEET_MONTHLY_CAP` | `1000` (C4-D2) |
| `PGX_CLINICAL_HOLD_LIFTED` | `true`: the same switch lifts the clinical hold for the API task (C4d-D1) |

It also gives the API task role one policy, `telesphoros-staging-api-help-model`, and nothing else does. The policy allows only
`bedrock:InvokeModel`, on the profile in `us-east-2`, and on the model in each destination region the founder recorded (`us-east-1`,
`us-east-2`, `us-west-2`) only with `bedrock:InferenceProfileArn` equal to that profile. There is no streaming action and no wildcard. The worker
and the issuer never get it. Off, neither the settings nor the policy exist. `help-model.guard.test.mjs` keeps these rules, and its Terraform plan
tests (`profiles.tftest.hcl`) check both sides of the switch and the refusal in production.

The founder turns it with the one-flag release modes ([staging-release.md](staging-release.md), step 6a), under the claim, after the release of
C4d's own commit:

```
CLAIM_OWNER=NAME scripts/staging/release/release.sh plan HELP-ON COMMIT OPERATION_ID
CLAIM_OWNER=NAME scripts/staging/release/release.sh apply HELP-ON COMMIT SHA256 OPERATION_ID
scripts/staging/release/release.sh verify HELP-ON COMMIT OPERATION_ID
```

- **The plan check** (`fence-plan.mjs`, `HELP_SETTINGS`) accepts only one shape. Both images stay the same. The API task definition is replaced
  and its service moves in place, changing nothing but the seven settings: absent before and exactly the values above after. Exactly
  `aws_iam_policy.api_help_model[0]` and its attachment to `telesphoros-staging-api-task` are created, and the policy's document is compared with
  the two statements above. Any other resource, output or drift is refused.
- **`HELP-ON` waits** for this release's `IMAGE` apply, its migrations, and the running image's verification record (a signature, or a
  break-glass record with a written reason), as `ASSESSMENT-ON` does.
- **`HELP-OFF` is the way back** and waits for nothing. It removes the seven settings, whatever their values, and deletes the policy and its
  attachment. The route then answers 503 `HELP_MODEL_OFF` again.
- **`release.sh verify`** (check 8) passes only when the running API task carries exactly the seven settings and the API task role carries the policy
  (`HELP-ON`), or neither (`HELP-OFF` and every other verification). It reads the role's attached policies with
  `aws iam list-attached-role-policies` and prints names, never a value.

**The rehearsal** (C4d's plan, section 4), after the first `HELP-ON`: `HELP-OFF`, check that the route answers 503 `HELP_MODEL_OFF` and that the
policy is gone, then `HELP-ON` again. It is recorded here, as the assessment's was. No agent session runs any of these.

## The monitor and the budget (spec 053 C4d)

Present in synthetic staging whether the switch is on or off, and applied with the release of C4d's commit (its `INFRA` plan). Staging goes from
44 alarms to 46.

| What | Reads | Raises |
| --- | --- | --- |
| Filter `HelpAnswers` | every `help-answer` line in the API log group, by `outcome` (`model` or `curated`) | nothing on its own |
| Filter `HelpWithheld` | the `help-answer` lines with `outcome` `curated`, by `reason` (each of `HELP_REASONS`) | nothing on its own |
| Alarm `telesphoros-staging-help-model-errors` | `MODEL_ERROR` plus `DEADLINE` | 3 or more in 5 minutes |
| Alarm `telesphoros-staging-help-cap-error` | `CAP_ERROR` (the caps could not be read) | any, in 5 minutes |
| Budget `telesphoros-staging-help-model-bedrock` | the account's Amazon Bedrock spend | email to `alarm_email` at 80% and 100% of $10 actual, and 100% forecast |

Both alarms go to `telesphoros-staging-audit-alarms`, and missing data is not breaching, so an idle Help raises nothing. `OVER_CAP` is counted, not
alarmed: it is the caps working. The filters read codes only: the line carries no question or answer text. They depend on `event`, `outcome` and
`reason` staying at the top level of the line, which `apps/backend/test/help-answer.e2e-spec.ts` and the guard both check.

**When `help-model-errors` fires:** each person got the curated answer, so nothing wrong was shown. Look at `HelpWithheld` by reason. A
`MODEL_ERROR` right after `HELP-ON` is most likely the role being refused by Bedrock (model access in the account, or the policy). `HELP-OFF`
takes a few minutes and is the way back.

**The budget measures after the fact**, up to a day late; the fleet cap is what bounds spend. At 1,000 answers a month and Haiku 4.5's list price,
the most the caps allow is about $5 a month. **One thing to confirm after the first billed call:** in Cost Explorer, whether this model's spend
appears under the service "Amazon Bedrock" or under a separate AWS Marketplace line for the model. If it is a Marketplace line, the budget's filter
misses it until a follow-up adds that service name; the account budget (`budget.tf`) covers it either way.

## Why the model is still silent after `HELP-ON`

- **Every product article is still a draft.** The model answers only from articles signed by two pharmacists (HC-D4), so even switched on, every
  question gets the curated answer: the caps are not asked and Bedrock sees no request. The first model call follows the founders signing an
  article, starting with `how-answers-are-checked`, in its own pull request.
- **Production waits for the BAA** (FR-H8), and for every condition in help-lane.md section 6, counsel's view included. Terraform accepts the
  switch in the synthetic profile only.

## The caps (FR-H10)

The help lane has its own caps in the database (migration 0078, `help_model_usage`), so Help can never spend the clinical lane's budget:

| Setting | Counts | Default |
| --- | --- | --- |
| `HELP_MODEL_TENANT_DAILY_CAP` | model calls per organization per UTC day | 0 |
| `HELP_MODEL_FLEET_MONTHLY_CAP` | model calls for the whole fleet per UTC month | 0 |

A call is counted only when the model is about to be called: a refused question, a question with no good match, or one with no signed article costs nothing. Over a
cap, the person gets the curated answer. A cap of 0 admits nothing. See [database.md](../database.md) for the table.

## What is kept

No question or answer text, anywhere: not in a table, a log or an error. Each question leaves one log line, the receipt (`event: help-answer`): the organization
id, the task, the template and model identity, the outcome, the reason code, the check codes, the cited and sent article ids, and the counters. C4's monitor
counts releases and withholdings by reason from these lines.

## What C4 added

- ~~a model adapter behind the lane's port, chosen by configuration, that passes the help gate in `verify`~~: C4a (Bedrock), registered by C4b;
- ~~the caps' values, and a kill switch rehearsed like `ASSESSMENT-OFF`~~: C4d (`HELP-ON` / `HELP-OFF`; the rehearsal is the founder's, above);
- ~~the monitor~~: C4d. The shadow review was done by both founders on 2026-12-03; the readiness record is help-lane.md section 6;
- ~~the Help drawer calling the route, and showing the curated answer whenever the route does not answer~~: done in C4c, on the AI assistance page.

None of this is applied by an agent session: the founder approves and applies it.
