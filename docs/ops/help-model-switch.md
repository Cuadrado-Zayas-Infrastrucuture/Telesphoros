# Help's model switch (spec 053 C3b)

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

## Why it cannot be switched on yet

- **There is no model.** Configuration refuses `HELP_MODEL=enabled` with "no model adapter exists (spec 053 C4)", and no adapter is registered: the route's tests
  supply a scripted one directly.
- **Production waits for the BAA** (FR-H8), and for every condition in help-lane.md section 6, counsel's view included.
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

- a model adapter behind the lane's port, chosen by configuration, that passes the help gate in `verify` (spec 053 section 4a);
- the caps' values, and a kill switch rehearsed like `ASSESSMENT-OFF` ([synthetic-assessment-switch.md](synthetic-assessment-switch.md));
- the monitor, the shadow review, and the readiness record;
- ~~the Help drawer calling the route, and showing the curated answer whenever the route does not answer~~: done in C4c, on the AI assistance page.

None of this is applied by an agent session: the founder approves and applies C4.
