# Plan: spec 053, slice C4d, Help's model switch in synthetic staging

**Status**: **Decided by the founder on 2026-12-03 (section 8). Plan not yet approved.** Plan only: no code, test, Terraform or AWS change.
Read against `main` at `e8dc7151`, after C4a to C4c (#536, #539, #537), C4a2 (#557), C4a3 (#562), the pin (#566) and C4a5 (#569). It
replaces section 7 of `plan-slice-c4.md` where they differ; that plan's decisions C4-D1 to C4-D4 stand.

## 1. Staging now (check 2)

The founder ran `scripts/staging/staging-status.sh` on 2026-12-03 at 12:47:36Z, on `main` `e8dc7151` (after #573, the facts of the
`f1bb7020` release):

```
field                 expected  live  status
api.revision          26  26  ok
api.digest            sha256:1500807100fba39b857d6c2f2de0773955e2640d1875ee15e4ff57396aa190ae  (live the same)  ok
worker.revision       21  21  ok
worker.digest         sha256:1500807100fba39b857d6c2f2de0773955e2640d1875ee15e4ff57396aa190ae  (live the same)  ok
alarms                44  44  ok
cloudfrontCachePaths  /assets/*  /assets/*  ok
newestMigration       0080  0080  ok
ready                 200  200  ok
plan: no changes (exit 0)
state serial: 125
merged after the applied commit, Terraform inputs: none
(every saved plan since spec 027: applied, exit 0)
claim: none
current: nothing to do
```

Clean: nothing drifts, nothing is pending, no claim is held.

## 2. What this changes from `plan-slice-c4.md` section 7

- **A release comes first.** The running image is `f1bb7020`. The adapter's later work merged after it: the request without a sampling value
  and with thinking off (C4a2, #557), the fenced reply (C4a3, #562), the pinned Haiku 4.5 profile (#566) and the glossary citations (C4a5, #569).
  On today's image every model answer would be withheld. So C4d's own commit is released the normal way (`MIGRATE`, `IMAGE`, `INFRA` as its
  plans need), and only then is `HELP-ON` run, on that image, exactly as `ASSESSMENT-ON` waited for its image apply.
- **The clinical hold** (C4d-D1): the same switch lifts it. `HELP-ON` sets `PGX_CLINICAL_HOLD_LIFTED=true` beside Help's settings; `HELP-OFF`
  removes both. The hold's only reader is Help's builder (`apps/backend/src/help/clinical-hold.ts`) and the clinical lane has no model adapter;
  `.github/ci/clinical-hold.test.mjs` keeps both true.
- **The engine checks three resources, not two.** The one-flag modes accept a plan that changes only the API task definition and its service
  (`fence-plan.mjs`). The Bedrock permission exists only while the switch is on (C4 section 7), so `HELP-ON` also creates one IAM policy and its
  attachment, and `HELP-OFF` deletes them. The engine gains this one family with those two extra resources, each checked by content.

## 3. The pull request (one, C4d-D4)

### Terraform (`infrastructure/terraform/`)

- **`help_model_enabled`** (bool, false), in a new `help-model.tf`. Its validation refuses it unless `deployment_profile = "synthetic"`, like
  `synthetic_assessment_enabled`; a local repeats the condition as the second layer.
- **The settings**, merged into `api_environment` only when the variable is on, from one map in `help-model.tf`:

  | Setting | Value |
  | --- | --- |
  | `HELP_MODEL` | `enabled` |
  | `HELP_MODEL_ID` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` |
  | `HELP_MODEL_REGION` | `us-east-2` |
  | `HELP_MODEL_PROFILE_ALLOWLIST` | the founder's FR-016 entry, exactly the JSON committed in `apps/ai-service/evals/help/profile-allowlist.json` |
  | `HELP_MODEL_TENANT_DAILY_CAP` | `50` (C4-D2) |
  | `HELP_MODEL_FLEET_MONTHLY_CAP` | `1000` (C4-D2) |
  | `PGX_CLINICAL_HOLD_LIFTED` | `true` (C4d-D1) |

  None is a secret. A guard test reads the allowlist file and the map and fails if they differ, so the entry has one source.
- **The permission**, a policy attached to the API task role, created only while the variable is on (`count`):
  - `bedrock:InvokeModel` on the profile, `arn:aws:bedrock:us-east-2:<account>:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`;
  - `bedrock:InvokeModel` on the model in each destination region, `arn:aws:bedrock:{us-east-1,us-east-2,us-west-2}::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0`,
    only with the condition `bedrock:InferenceProfileArn` equal to that profile's ARN, so the role cannot call the model directly.

  Nothing else: no `InvokeModelWithResponseStream` (the adapter does not stream), no `bedrock:*`, no wildcard model. The worker and the issuer
  never get it. A guard test asserts these exact actions, resources and condition.
- **No new network.** The tasks already reach AWS over HTTPS (`network-synthetic.tf`); no interface endpoint in synthetic staging.

### The monitor (standing, applied with the release; present whether the switch is on or off)

- **Metric filters** on the API log group, reading the `help-answer` line's codes only (it carries no text):
  - `HelpAnswers`: `{ $.event = "help-answer" }`, with a dimension on `outcome` (`model` or `curated`);
  - `HelpWithheld`: the same with `outcome = "curated"`, with a dimension on `reason` (each of `HELP_REASONS`).
- **Two alarms** into `telesphoros-staging-audit-alarms` (C4d-D3), so staging goes from 44 to 46:
  - `help-model-errors`: `MODEL_ERROR` plus `DEADLINE`, 3 or more in 5 minutes;
  - `help-cap-error`: any `CAP_ERROR` in 5 minutes (the caps could not be read; the person got the curated answer).

  `OVER_CAP` is counted, not alarmed: it is the caps working. Missing data is not breaching, so an idle Help raises nothing.
- **A Bedrock budget** (C4d-D2): a second `aws_budgets_budget`, `COST`, monthly, **$10**, filtered to the service Amazon Bedrock, emailing
  `alarm_email` at 80% and 100% of actual spend and 100% of forecast, like the account budget. Present only in the synthetic profile with API
  hosting on. At the fleet cap of 1,000 answers a month and Haiku 4.5's list price ($1 per million input tokens, $5 per million output, a few
  thousand tokens an answer), the most the caps allow is about $5 a month; the budget catches a wrong cap or a price surprise in money.

### The release modes (`scripts/staging/release/`)

- **`HELP-ON` and `HELP-OFF`**, a fourth family in `fence-vars.mjs` and `fence-plan.mjs`, run with `plan.sh` and `apply.sh` like
  `ASSESSMENT-ON`. The checked plan:
  - keeps both images unchanged and targets synthetic `us-east-2` staging, as every one-flag mode does;
  - replaces the API task definition, updates its service in place, and changes nothing else in the task beyond the seven settings: all
    absent before and exactly the values above after (`HELP-ON`), or the reverse (`HELP-OFF`);
  - creates (`HELP-ON`) or deletes (`HELP-OFF`) exactly `aws_iam_policy.api_help_model[0]` and its attachment to `telesphoros-staging-api-task`,
    and the policy's document is exactly the two statements above;
  - changes no other resource, output or alarm.
- `HELP-ON` waits for this commit's `IMAGE` apply, as `ASSESSMENT-ON` does. `HELP-OFF` waits for nothing: it is the way back.
- **The guards:** `fence-plan.test.mjs` gains the new family's cases (a real-shaped plan accepted; a ninth setting, a changed value, a wider
  action, a missing condition, another resource, a changed image each refused). `clinical-hold.test.mjs` gains a short list of files allowed to
  *name* the switch without reading it (`fence-plan.mjs` and its tests, which only compare plan text); `READERS` stays one file.

### Docs

- `docs/ops/help-model-switch.md`: the Terraform, the modes with their commands, the monitor and the budget; "cannot be switched on yet" goes.
- `docs/ops/staging-release.md`: `HELP-ON` and `HELP-OFF` beside the assessment's modes.
- `environments.md` and `staging-expected.json` are **not** changed by this PR. The release's step-7 PR records the 46 alarms; the `HELP-ON`
  facts PR records the switch, as the assessment's was.

## 4. The founder's steps after it merges

1. `staging-status.sh`, then the release of C4d's commit (runbook steps 1 to 8). Its `INFRA` plan adds the two filters, the two alarms and
   the budget, and nothing for the switch (the variable is false). The step-7 PR records alarms 46.
2. Read the readiness list (section 5). Then `HELP-ON`: `plan.sh HELP-ON COMMIT on-001`, read the plan, `apply.sh` with its hash.
3. **The rehearsal:** `HELP-OFF`, check the route answers 503 `HELP_MODEL_OFF` and the policy is gone; then `HELP-ON` again. Recorded in the
   runbook, as the assessment's was.
4. A facts PR records the switch on.

No agent session runs any of these.

## 5. What still keeps the model silent after `HELP-ON`

**Every one of the 17 Help articles is a draft.** The model answers only from articles signed by two pharmacists (HC-D4), so after `HELP-ON`
every question still gets the curated answer and no model is called: the route asks the caps nothing and Bedrock sees no request. The first
model call follows the founders signing an article, starting with `how-answers-are-checked` (help-lane.md section 6). Signing is the founders'
own step, in its own PR.

help-lane.md section 6 (FR-H11) in synthetic staging after C4d:

| Condition | State |
| --- | --- |
| Thresholds met by a live run | Done (run 4, 2026-12-02) |
| Shadow answers reviewed | Done (both founders, 2026-12-03) |
| Monitor live | After the release of this commit |
| Rollback rehearsed | After step 3 |
| `how-answers-are-checked` signed | Founders, not started |
| BAA executed; counsel's view (HL-D2) | Before real use; not needed for synthetic staging |

## 6. What does not change

The help lane, its checks, prompt, template digest, gate and evaluation set; the adapter; the backend and the AI assistance page; the clinical
lane (no adapter); the caps' code; production, still refused by the variable's validation. Nothing stored beyond the receipt line.

## 7. Risks

- **The task role's first call may be refused** if the account's model access differs from the founder's identity. The adapter's error
  becomes the curated answer and `help-model-errors` alarms; `HELP-OFF` takes a few minutes.
- **The metric filter's JSON path** depends on the receipt line keeping `event` and `outcome` at the top level; a test on the line's shape in
  `apps/backend` holds it.
- **Budgets measure after the fact**, up to a day late. The fleet cap is what bounds spend; the budget only shows a wrong cap.
- **The engine grows a family that touches IAM.** Its checks compare the policy document exactly, so a wider grant cannot pass as `HELP-ON`.

## 8. Decisions for the founder (decided 2026-12-03)

- **C4d-D1. The clinical hold.** **Decided: the same switch (recommended).** `HELP-ON` lifts it for the API task with Help's settings,
  `HELP-OFF` restores it. Alternative: its own variable and modes, two applies each way.
- **C4d-D2. The Bedrock budget.** **Decided: $10 a month (recommended).** Alternatives: $5, right at the caps' ceiling; $25, room for higher
  caps later.
- **C4d-D3. The alarms.** **Decided: model errors (3 or more in 5 minutes) and any `CAP_ERROR` (recommended).** Alternatives: also any
  `OVER_CAP`; or model errors on the first one.
- **C4d-D4. The sequence.** **Decided: one PR, then a release of its commit, then `HELP-ON` (recommended).** Alternative: the monitor first,
  the switch in a second PR and release.

## 9. How this plan was checked

Read from `main` at `e8dc7151`: `plan-slice-c4.md`, `plan-slice-c4a2.md`, `docs/ops/help-model-switch.md`, `apps/backend/src/config/env.ts`
(the settings' rules), `apps/backend/src/help/help.module.ts` (the receipt line), `apps/ai-service/src/help/contracts.ts` (`HELP_REASONS`),
`infrastructure/terraform/api-compute.tf` (the task environment, the task role, the existing log alarms), `budget.tf`,
`scripts/staging/release/fence-plan.mjs` (the one-flag families and their two-resource rule), `.github/ci/clinical-hold.test.mjs`,
`packages/help-content/src/help.en.json` (17 articles, all `draft`), and `git log f1bb7020..main`. The staging table is the founder's. No code
ran, and nothing was read from AWS.
