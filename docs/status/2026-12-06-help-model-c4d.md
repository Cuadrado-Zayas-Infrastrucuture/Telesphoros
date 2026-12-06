# Help's model: the switch in synthetic staging (spec 053 C4d)
Date: 2026-12-06

C4d's code, as planned in `specs/053-help-chat/plan-slice-c4d.md`. Nothing is applied by this change.

- **`infrastructure/terraform/help-model.tf`:**
  - The switch `help_model_enabled`: off by default, refused outside the synthetic profile.
  - On, the API task gets Help's seven settings, the clinical hold lifted among them (C4d-D1). The founder's FR-016 entry is read from its
    committed file.
  - On, the API task role gets one policy: `bedrock:InvokeModel` on the pinned profile, and on its model only through that profile.
  - Whether the switch is on or off: two metric filters on the `help-answer` line, the alarms `help-model-errors` and `help-cap-error`
    (staging 44 to 46), and a $10 Bedrock budget.
  - `help-model.guard.test.mjs` and three Terraform plan tests keep these rules.
- **The release modes `HELP-ON` and `HELP-OFF`:**
  - `fence-plan.mjs` gains a fourth family, the only one that touches IAM. It accepts the task's seven settings, and exactly one policy and its
    attachment, with the policy document compared exactly.
  - `HELP-ON` waits for the release like `ASSESSMENT-ON`. `HELP-OFF` waits for nothing.
  - `verify.sh` gains check 8: the settings and the policy are present exactly when `current.tfvars` says so.
  - Tests: `help-plan.test.mjs`, and the plan, apply and verify tests.
- **Guards and docs:**
  - `.github/ci/clinical-hold.test.mjs` lists three files that name the hold's switch only to compare plan text; the reader is still one file.
  - The backend's receipt test pins `outcome` at the top level of the line the filters read.
  - Docs: `docs/ops/help-model-switch.md` and `docs/ops/staging-release.md`.

**The founder's steps after this merges** (C4d's plan, section 4):
1. Release this commit; its `INFRA` plan adds the monitor, and its step-7 pull request records 46 alarms.
2. Run `HELP-ON`.
3. Rehearse `HELP-OFF` and `HELP-ON`.
4. Open a facts pull request.

Every Help article is still a draft, so no model is called until the founders sign one.
