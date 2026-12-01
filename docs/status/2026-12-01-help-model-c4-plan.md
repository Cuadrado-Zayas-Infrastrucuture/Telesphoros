# Help's model, slice C4: the plan
Date: 2026-12-01

[The C4 plan](../../specs/053-help-chat/plan-slice-c4.md) for spec 053: a Bedrock adapter with a pinned Haiku-class Claude model in `us-east-2` behind the help
lane's port (C4a), the backend registering it when the switch is on (C4b), the Help drawer asking the route and showing exactly one answer (C4c), and the
Terraform, the `HELP-ON` and `HELP-OFF` kill switch and the monitor, applied by the founder in synthetic staging only (C4d). The founder decided C4-D1 to C4-D4 as
recommended on 2026-12-01: Bedrock Haiku-class, caps of 50 per organization per day and 1,000 per month, one answer after a wait, and release modes like the
assessment's switch. The plan itself awaits approval.

Before C4a, the founder checks Bedrock access read-only; before C4d, `staging-status.sh`. Every Help article is still a draft, so even switched on, no model is
called until articles are signed. Plan only; no code, Terraform or AWS change.
