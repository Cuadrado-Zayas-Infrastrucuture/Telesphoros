# Help's model in the backend, behind two switches (spec 053 slice C4b)
Date: 2026-12-01

The backend can now build Help's model: the Bedrock adapter from C4a, as the help lane's port. It does so only when `HELP_MODEL=enabled` **and** the
founder's clinical hold is lifted (founder decision 2026-12-01: the hold governs Help's model too). Otherwise nothing is built, and the route answers
503 `HELP_MODEL_OFF` as before.

- **Configuration** (`config/env.ts`) replaces C3b's "no model adapter exists" refusal with the adapter's settings: `HELP_MODEL_ID` (the pinned model),
  `HELP_MODEL_REGION` (`us-east-2` only), and, for a geographic profile, the founder's FR-016 entry in `HELP_MODEL_PROFILE_ALLOWLIST`, all checked by
  the adapter's region rule; both caps must be above 0. None of them is accepted while the switch is off.
- **The clinical hold** gets its one reader, `help/clinical-hold.ts`: only the exact text `true` lifts it. `.github/ci/clinical-hold.test.mjs` now names
  it as the reader, checks it compares to `'true'` exactly and has its spec, and lets the backend name the adapter's builder.
- **Tests:** the reader (only `true`; absent, `TRUE`, ` true`, `1`, `yes` hold), the port (built with both switches, null with either off), and each
  configuration rule both ways. `.env.example` and the runbook (`docs/ops/help-model-switch.md`) describe both switches.

Nothing sets either switch in any environment, every article is a draft, and production stays refused. No migration, Terraform or AWS change.
