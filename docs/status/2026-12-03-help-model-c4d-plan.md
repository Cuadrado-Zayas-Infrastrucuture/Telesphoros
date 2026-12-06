# Help's model: the C4d plan (the switch in synthetic staging)
Date: 2026-12-03

`specs/053-help-chat/plan-slice-c4d.md` plans the last C4 slice: the `help_model_enabled` Terraform variable (synthetic profile only), the
Bedrock permission that exists only while it is on, the `HELP-ON` and `HELP-OFF` release modes, a monitor with two alarms (model errors, cap
errors), and a $10 Bedrock budget. The founder decided C4d-D1 to D4 on 2026-12-03, as recommended: the same switch lifts the clinical hold for
Help. The plan quotes the clean staging table of 2026-12-03. A release of C4d's commit comes before `HELP-ON`, because the running image predates
the adapter's fixes. Every Help article is still a draft, so even switched on, no model is called until the founders sign one. Plan only.
