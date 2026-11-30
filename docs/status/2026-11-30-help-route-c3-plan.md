# Spec 053 slice C3: plan for Help's backend route, off

Date: 2026-11-30

[The plan](../../specs/053-help-chat/plan-slice-c3.md) connects the backend to the help lane that C2 built, and keeps it off everywhere,
in two pull requests:
- **C3a** exports the help lane from `apps/ai-service`, with the articles bundled into its build, and makes the backend depend on it. No
  route yet.
- **C3b** adds `POST /help/answer` behind a switch, `HELP_MODEL`, that configuration refuses to turn on until C4 adds a real model. It also
  adds the help lane's own caps in the database, and one log line per question that holds no text.

Nothing on screen changes: the Help drawer keeps its C1 answers, and nothing calls the route yet.

The founder decided on 2026-11-30, as recommended:
- the caps live in the database, in C3b (C3-D1);
- the route answers 503 while the switch is off (C3-D2);
- the receipt is one log line per question, with no text (C3-D3).

Plan only: no code or test change.
