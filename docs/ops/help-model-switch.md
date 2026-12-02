# Help's model switch (spec 053 C3b, C4b)

Date: 2026-12-01. Synthetic data only. **Nothing here can be switched on yet, and nothing has been planned or applied in any environment.** Plan:
[plan-slice-c3.md](../../specs/053-help-chat/plan-slice-c3.md); the lane: [help-lane.md](../../specs/003-llm-harness/help-lane.md).

## What it is

`HELP_MODEL` is a setting of the API, `disabled` by default. It opens one route, `POST /api/v1/help/answer`, which sends a person's Help question, the screen they
are on, and their roles from their session to the help lane in `apps/ai-service`. The lane answers with a model answer that passed every check, or with exactly the
curated answer the AI assistance page (once the Help drawer; spec 053 C1b) already shows.

| | While `disabled` (today, everywhere) |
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

## Why it is still off

- **Nothing sets the switches** in any environment. C4d adds them to synthetic staging through Terraform (`HELP-ON`), applied by the founder.
- **Production waits for the BAA** (FR-H8), and for every condition in help-lane.md section 6, counsel's view included. Terraform accepts the switch
  in the synthetic profile only.
- **Every product article is still a draft.** The model answers only from signed articles (HC-D4), so even switched on, every question would get the curated
  answer and no model would be called.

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

## What C4 must add before this can be on

- ~~a model adapter behind the lane's port, chosen by configuration, that passes the help gate in `verify`~~: C4a (Bedrock), registered by C4b;
- the caps' values, and a kill switch rehearsed like `ASSESSMENT-OFF` ([synthetic-assessment-switch.md](synthetic-assessment-switch.md));
- the monitor, the shadow review, and the readiness record;
- ~~the Help drawer calling the route, and showing the curated answer whenever the route does not answer~~: done in C4c, on the AI assistance page.

None of this is applied by an agent session: the founder approves and applies C4.
