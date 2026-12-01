# Spec 053 slice C3b: Help's backend route, off

Date: 2026-12-01

The second of C3's two pull requests ([plan](../../specs/053-help-chat/plan-slice-c3.md) section 4). The backend now has `POST /api/v1/help/answer`, and it is
off everywhere ([runbook](../ops/help-model-switch.md)):
- **The switch.** `HELP_MODEL`, `disabled` by default, and refused when enabled until C4 adds a model adapter. While off, the route answers 503 `HELP_MODEL_OFF`
  after sign-in and role, before the body is read (C3-D2).
- **The route.** It sends only the question, the screen read from the address, and the person's roles from their session. It answers with the released model
  answer or exactly the curated one, and never says why a model answer was withheld.
- **The caps** (C3-D1). Migration 0078 adds `help_model_usage`, one row per organization per day and one for the fleet per month, reached only through
  `help_model_admit`. The help lane asks for a place only when it is about to call the model (a new `admit` step, with the reasons `OVER_CAP` and `CAP_ERROR`).
  Both caps default to 0, which admits nothing.
- **The receipt** (C3-D3). One log line per question, with ids, codes and counters and no text.

Tests: the route at every role, switched off and on with a scripted model (every product article is a draft, so the model is never reached); the caps in memory
and in PostgreSQL, including a race for the last place and the application login's lack of table access; and a scan that no question appears in a log.

Nothing on screen changes: the Help drawer still answers from its curated articles and does not call the route.
