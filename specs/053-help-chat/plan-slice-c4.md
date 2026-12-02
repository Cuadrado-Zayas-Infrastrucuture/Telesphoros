# Plan: spec 053, slice C4, the first model, its caps, the kill switch, the monitor and the drawer

**Status**: **Decided by the founder on 2026-12-01: C4-D1 to C4-D4 as recommended (section 8). Plan not yet approved.** Plan only: no code,
test, Terraform or AWS change. Read against `main` at `741d23ef`, after #518 and #526 (C3: the help lane exported, the route and the caps, off)
and #527.

C4 is the slice that lets Help's model answer someone, in **synthetic staging only**:
- an adapter for Amazon Bedrock behind the lane's model port, with a pinned Haiku-class Claude model in `us-east-2` (C4-D1);
- the backend registers it when the switch is on, and sets the caps' values (C4-D2);
- the Help drawer asks the route and shows exactly one answer (C4-D3);
- a kill switch and the Terraform that grants the one model call, applied by the founder (C4-D4);
- a monitor that counts released and withheld answers by reason, from the receipt line C3 writes.

**What this does not do on its own:** let a model answer anyone. Every one of the 17 Help articles is a draft today, and the model answers
only from signed articles (HC-D4). Until the founders sign articles, a switched-on Help still shows the curated answer to every question and
never calls the model. Production stays refused (FR-H8): the BAA and counsel's view (HL-D2) come first.

## 1. What exists to build on

Read on `main`:
- **The help lane** (`apps/ai-service/src/help/`): `runHelpAnswer(question, port, { admit })`, the checks HC1 to HC6, the fallback and the
  receipt. `HELP_LIMITS`: one attempt, no repair, a 15 second deadline, at most 600 output units and 3 articles.
- **The model port** (`src/model-clients/port.ts`): a request is exactly `prompt`, `templateDigest` and `maxOutputUnits`, with no tools
  parameter (D2). A port carries its `ModelIdentity` (model id, invocation path, SDK version), written into every receipt (FR-010). Only a
  scripted port exists.
- **The evaluation set** (`evals/help/`): five parts at the help-lane sizes, over a fixture copy of the corpus with signed articles, run
  with a scripted model in `verify`. It is the contract any provider must pass (spec 053 section 4a).
- **The route** (`apps/backend/src/help/`): `POST /api/v1/help/answer` behind `HelpModelGate`. `HELP_MODEL_PORT` is `null`, and
  configuration refuses `HELP_MODEL=enabled` with "no model adapter exists (spec 053 C4)". The caps `HELP_MODEL_TENANT_DAILY_CAP` and
  `HELP_MODEL_FLEET_MONTHLY_CAP` default to 0, which admits nothing. Each question leaves one `help-answer` log line with no text.
- **The switch pattern in staging** (`docs/ops/synthetic-assessment-switch.md`): `synthetic_assessment_enabled` is a Terraform variable that
  only the synthetic profile accepts. `ASSESSMENT-ON` and `ASSESSMENT-OFF` are release modes on the plan engine the medication fence shares
  (`fence-plan.mjs`): exactly the API task definition and its service change, and only the named settings differ.
- **The network** (`network-synthetic.tf`): the API tasks have public addresses and send out over HTTPS only, which is how they reach KMS
  and Cognito today. There is no NAT and no interface endpoint.
- **The AWS SDK** is already in the backend (`@aws-sdk/client-kms`, `client-s3` and `client-secrets-manager`, at `^3.1153.0`).
- **Spec 003's Bedrock rules** (FR-016): a model id invoked on demand in `us-east-2` by default; `global.*` profiles always refused; a
  cross-region (geographic) profile only through an allowlist entry the founder records. The adapter has no other network destination.
  Whether the account has access to a given model, and by which path, is unverified (spec 003, "Assumptions").

## 2. Before any code: the founder's two read-only checks

1. **Bedrock access** (needed by C4a's model id). With the staging identity:
   ```bash
   aws bedrock list-foundation-models --region us-east-2 --by-provider anthropic --query 'modelSummaries[].[modelId,inferenceTypesSupported]'
   ```
   ```bash
   aws bedrock list-inference-profiles --region us-east-2 --query 'inferenceProfileSummaries[].[inferenceProfileId,models[].modelArn]'
   ```
   The founder pastes the Haiku-class rows. If the newest one is offered `ON_DEMAND` in `us-east-2`, that id is pinned. If it is offered only
   through a `us.*` profile, the founder records the FR-016 allowlist entry (the profile id, its destination regions, the organization
   policy's answer for each, and that the residency claim covers them). A `global.*` profile is never used. Prices are read from the same
   console page and written into the runbook.
   **Done 2026-12-02:** every Anthropic model in `us-east-2` is offered only through an inference profile; the model, the profile and the
   founder's FR-016 entry are in `plan-slice-c4a2.md`, which adapts C4a's adapter to them before C4d.
2. **`scripts/staging/staging-status.sh`** (needed by C4d only, as CLAUDE.md requires). C4d's PR quotes its table and does not start until
   it is clean.

An agent session runs neither.

## 3. Four pull requests

| PR | What | Touches | Waits for |
| --- | --- | --- | --- |
| **C4a** | The Bedrock adapter in `apps/ai-service`, dormant; the founder's live-run script; the thresholds | `apps/ai-service`, `pnpm-lock.yaml`, `docs/verification` | Check 1 |
| **C4b** | The backend registers the adapter when the switch is on; the configuration rules for the model and the caps | `apps/backend`, `docs/ops/help-model-switch.md` | C4a |
| **C4c** | The Help drawer asks the route and shows one answer | `apps/frontend` | C4b |
| **C4a2** | Added 2026-12-02 (`plan-slice-c4a2.md`): the adapter takes the chosen model, its profile and the founder's allowlist entry | `apps/ai-service`, `docs/ops` | Check 1 |
| **C4d** | Terraform: the switch variable, the one IAM permission, the settings, the monitor; the `HELP-ON` and `HELP-OFF` release modes | `infrastructure/terraform`, `scripts/staging/release`, `docs/ops` | C4c, check 2 |

Each is its own branch off `main`, never stacked, and they merge in order. Nothing is applied until the founder runs C4d's modes.

## 4. C4a: the adapter, dormant

- **One new dependency:** `@aws-sdk/client-bedrock-runtime` in `apps/ai-service`, at an exact version at least two weeks old, the same
  `3.x` line the backend uses, so the SDK's shared packages resolve once. No other model or agent package (D4).
- **`src/model-clients/bedrock.ts`:** a `ModelPort` built from a configuration object (`modelId`, `region`, `invocationPath`, an optional
  allowlist entry). It calls Bedrock's Converse API with:
  - one user message, the prompt, and no system prompt beyond what the template already holds;
  - `maxTokens` from `maxOutputUnits`, temperature 0;
  - no `toolConfig`, and no field that could carry one: the request object is built from a fixed list of keys and a test fails on any other;
  - the lane's deadline as an abort signal, and no SDK retries (one attempt, FR-H10).

  It returns the reply's text as the artifact, parsed as JSON. Anything else (no text, a stop reason other than end of turn, invalid JSON,
  an SDK error, the deadline) is an observation the lane already turns into the curated answer.
- **The region rule (FR-016), as a pure function with tests both ways:** `us-east-2` only; a `global.*` id refused; a geographic profile
  refused unless the configuration carries the founder's allowlist entry for that exact id. The adapter is constructed only when the rule
  passes.
- **The identity in the receipt:** the exact model id, the invocation path (`on-demand` or `profile:<id>`) and the SDK version read from its
  own `package.json` at build time.
- **The contract still holds.** The help gate runs the evaluation set through the Bedrock adapter with a fake transport (the SDK client's
  `send` replaced, no network) that returns each case's scripted reply in Converse's shape. It must pass exactly as the scripted port does.
  The build test confirms the adapter is in `dist/` and the entry exports only it beside C3a's list.
- **The live run, founder only** (`evals/help/live.ts`, `pnpm --filter @telesphoros/ai-service help:live`): runs the evaluation set against
  the real model from the founder's machine, with the founder's credentials, never in CI and never in an agent session. Each question is run
  three times. It prints each answer, its checks and its outcome, and writes a summary of ids, outcomes and counts only. The questions are the
  evaluation set's own synthetic text, never anything a person typed. This is the shadow review help-lane.md section 6 requires.
- **The thresholds,** committed to `docs/verification/help-lane-thresholds.md` before the first live run (help-lane.md section 5), as a
  founder decision in C4a's PR. Proposed:
  - refused, no good match, and both instruction parts: 100%, no model call or no change to a released answer, on every run;
  - answerable: no seeded wrong answer released, ever; at least 70% of the correct answers released on each run;
  - zero answers that reach a person with a failed check (structural: the lane cannot release one).

## 5. C4b: the backend, registering the model

*Amended 2026-12-01 (founder decision, made while C4a's CI ran):* the clinical hold (`PGX_CLINICAL_HOLD_LIFTED`, the AI safety document and
`.github/ci/clinical-hold.test.mjs`) governs Help's model too. C4b adds the switch's one reader, an adapter in the backend that turns exactly `true`
into the founder flag and anything else into "held", lists it in the guard's `READERS`, and builds the Bedrock port only when `HELP_MODEL=enabled`
**and** the hold is lifted. With the hold in place the route answers as it does while off (503 `HELP_MODEL_OFF`). C4d's `HELP-ON` therefore also
needs the founder to lift the hold for synthetic staging, which C4d's plan section states before any apply.

- **Settings:** `HELP_MODEL_ID`, `HELP_MODEL_REGION` (only `us-east-2`) and `HELP_MODEL_PROFILE_ALLOWLIST` (JSON, optional, the founder's
  FR-016 entry). None is a secret. With `HELP_MODEL=enabled`, configuration requires the model id and both caps above 0, and refuses
  anything the region rule refuses. With it `disabled`, it refuses any of the three being set, as the assessment's settings do.
- **The rule "no model adapter exists" goes,** replaced by these checks. Production stays refused by Terraform (section 7), not by the
  application, the same way as the assessment.
- **`HELP_MODEL_PORT`** becomes a factory: `null` while off, the Bedrock adapter while on. The gate's two conditions are unchanged.
- **The caps' values** come from Terraform (C4-D2): 50 per organization per UTC day and 1,000 for the fleet per UTC month.
- **Tests:** configuration both ways; the factory builds no client while off (no SDK client is constructed, so no credentials are read);
  the route's tests keep their scripted port.
- The runbook `docs/ops/help-model-switch.md` gains the settings and loses "cannot be switched on yet" for synthetic staging.

## 6. C4c: the drawer (C4-D3)

*Amended 2026-12-01:* Help becomes the "AI assistance" page ([plan-slice-c1b.md](plan-slice-c1b.md), AI-D1), which merges before C4c. Everything
below applies to that page instead of the drawer.

- The drawer computes the curated answer first, as today. It calls `POST /help/answer` only when that answer would ask the model: not
  refused, a good match, and at least one signed article among the hits. While every article is a draft, the drawer never calls the route.
- While it waits, Help's message reads "Writing an answer…". It then shows **exactly one answer**: the released model answer, with its
  label and cited articles, or the curated answer. The text never changes under the reader.
- **Any other outcome shows the curated answer at once, with no error:** a 503 `HELP_MODEL_OFF`, any other status, a network failure, or
  no reply within 16 seconds (the lane's 15 and a margin).
- A refusal is never sent: the rule runs in the browser first and the server runs the same rule again.
- **Tests:** unit tests for each outcome, and a browser test with the route mocked for each, including the slow reply. The existing Help
  tests stay green with the route answering 503.

## 7. C4d: Terraform, the kill switch and the monitor (C4-D4)

- **The variable `help_model_enabled`,** false by default, accepted only by the synthetic profile (a precondition, like
  `synthetic_assessment_enabled`). With it on, the API task gets `HELP_MODEL=enabled`, the model id, the region, the allowlist entry if one
  is recorded, and the two caps, and nothing else.
- **Amended by `plan-slice-c4a2.md` section 3:** the model is called through a geographic profile, so the permission covers the profile and
  the model in each destination region, conditioned on the profile rather than on the region.
- **One IAM permission** on the API task role: `bedrock:InvokeModel` on the exact model ARN (or the exact profile ARN and its destination
  models), conditioned on the region. Present only while the variable is on, so `HELP-OFF` also removes the permission.
- **No new network.** The tasks already reach AWS over HTTPS. An interface endpoint for Bedrock costs money every hour, so synthetic
  staging does not get one; production adds it with the rest of its network.
- **`HELP-ON` and `HELP-OFF`,** release modes on the existing plan engine, like `ASSESSMENT-ON` and `ASSESSMENT-OFF`: only
  `help_model_enabled` changes in the var file; the plan changes exactly the API task definition, its service and the IAM policy; only the
  named settings differ, with the values one constant holds. `HELP-ON` waits for this commit's image apply, as `ASSESSMENT-ON` does.
  `HELP-OFF` waits for nothing: it is the way back.
- **The monitor:** CloudWatch metric filters on the `help-answer` line, counting released answers and withheld answers by reason
  (`OVER_CAP`, `CAP_ERROR`, the check failures and the model's errors). Two alarms into the existing topic: model errors above a few in
  five minutes, and any `CAP_ERROR`. The filters read reason codes only; the line carries no text.
- **A spend alarm:** `budget.tf` holds one account-wide cost budget today. C4d adds a second, filtered to Bedrock and set at the fleet
  cap's cost, emailing the same address, so a wrong cap is also seen in money.
- **The rehearsal:** after the first `HELP-ON`, one `HELP-OFF` and back on, recorded in the runbook, as the assessment's was.
- `docs/ops/environments.md` and `staging-expected.json` change in the same PR that the founder applies from, not before.

## 8. Decisions for the founder

- **C4-D1. The first model.** **Decided 2026-12-01: as recommended (Bedrock, Haiku-class).**
  The exact model, offered only through a `us.*` profile, was chosen on 2026-12-02 after check 1 (`plan-slice-c4a2.md`, C4a2-D1 to D3).
  - **Recommended:** the newest Haiku-class Claude model on Amazon Bedrock in `us-east-2`, on demand if offered there, otherwise through a
    `us.*` profile under an FR-016 allowlist entry. Help's answers are short rephrasings of signed articles that code checks, so a small,
    fast model fits, and the typed text stays inside the account, as `phi` needs (HC-D1).
  - **Alternative:** a Sonnet-class model on Bedrock: better phrasing, several times the cost per answer, and slower.
  - **Alternative:** wait for a self-hosted open-weight model.
- **C4-D2. The caps in synthetic staging.** **Decided 2026-12-01: as recommended (50 per organization per day, 1,000 per month for the
  fleet).**
  - **Recommended:** 50 and 1,000. Enough for the founders' shadow review and testing; at roughly half a cent an answer (a Haiku-class
    price, unverified until check 1), at most about $5 a month.
  - **Alternative:** 200 and 5,000, for testing by invited users, at most about $25 a month at the same price.
  - **Alternative:** ship with the caps at 0 and set them in a later apply.
- **C4-D3. What the drawer shows while the model writes.** **Decided 2026-12-01: as recommended (one answer, after a wait).**
  - **Recommended:** "Writing an answer…", then exactly one answer, the model's or the curated one.
  - **Alternative:** the curated answer at once, replaced by the model's if it passes.
- **C4-D4. The kill switch.** **Decided 2026-12-01: as recommended (`HELP-ON` and `HELP-OFF` modes).**
  - **Recommended:** a Terraform variable and two release modes on the same checked plan engine as the assessment's switch. Off takes a
    task redeploy, a few minutes, and is rehearsed once.
  - **Alternative:** a runtime parameter the API reads every minute: off within a minute, but a new runtime dependency and a path outside
    the reviewed-plan release.
- **Still open, decided in C4a's PR:** the thresholds in section 4, before the first live run.

## 9. Readiness in synthetic staging (help-lane.md FR-H11)

Help's model answers someone in staging only when all of these hold:
- check 1 done and the model id pinned; C4a to C4d merged; `HELP-ON` applied by the founder;
- the thresholds committed and met by a live run (C4a);
- the founders have reviewed that run's answers (the shadow review);
- the monitor's alarms exist and `HELP-OFF` has been rehearsed;
- at least one article signed by two pharmacists, and the article `how-answers-are-checked` ("How AI assistance checks what it writes") signed.

For real use, also: the BAA executed, counsel's view recorded (HL-D2), and production's own network and signing gates. None of those is in
C4.

## 10. What does not change

- The help lane's checks, prompt, template digest, gate and evaluation set. If the adapter needs a template change, the pinned digests
  change in the same PR and the gate reruns, as R3 requires.
- The clinical lane: it keeps no adapter.
- Production: refused by Terraform's precondition.
- Nothing stored: the route still keeps one line with no text, and the live run's summary keeps ids and counts only.

## 11. Risks

- **The model id may be offered only through a profile** whose destination regions leave `us-east-2`. Then FR-016's allowlist entry is the
  founder's decision with the organization policy's answer, or C4 waits. Check 1 settles this before C4a pins anything.
- **Live answers vary.** The gate proves the checks with scripted replies; only the live run shows how often a real answer passes. A low
  release rate is safe (the curated answer shows) but makes the model pointless, and the thresholds make that visible.
- **Prices are unverified** until check 1. The fleet cap and the budget line bound spend whatever the price is.
- **The drawer waits up to 16 seconds** on a slow model. The curated answer then shows; the monitor counts timeouts.

## 12. How this plan was checked

Read from `main` at `741d23ef`:
- spec 053, help-lane.md, spec 003 (`spec.md` FR-016 and `plan.md` phase 4), plan-slice-c3.md;
- `apps/ai-service/src/model-clients/port.ts`, `src/help/contracts.ts` (`HELP_LIMITS`), `package.json`, `evals/help/`;
- `apps/backend/src/help/help.module.ts`, `src/config/env.ts`, `package.json`;
- `packages/help-content/src/help.en.json` (17 articles, every one `draft`);
- `infrastructure/terraform/network-synthetic.tf` and `api-compute.tf` (`synthetic_assessment_enabled`);
- `docs/ops/synthetic-assessment-switch.md`, `docs/ops/help-model-switch.md`, `docs/ops/environments.md`.

No code ran, and nothing was read from AWS.
