# CI: a documentation-only run builds the AI library before the Terraform tripwire

Date: 2026-12-01

## What was wrong

Pull request #545 changed only `README.md`, and its `verify` check failed in the "Terraform security tripwire" step: 562 of 563 tests passed, and `infrastructure/terraform/api-compute.guard.test.mjs` could not import `apps/backend/src/config/env.ts` (`Cannot find module .../@telesphoros/ai-service/dist/index.js`).

The README was not the cause. #539 made the configuration loader import `@telesphoros/ai-service` (the route check for Help's model). A documentation-only run skips "Production builds" and built only `@telesphoros/shared-types` before the guards, so the library the loader now needs was never built. #545 was the first documentation-only run after #539; every such run would have failed the same way.

## What changed

- `.github/workflows/ci.yml`: a second unconditional build step before the tripwire, `pnpm --filter @telesphoros/ai-service build`. The library's own `prebuild` builds `jobs` and `shared-types` first.
- `.github/ci/scope.test.mjs`: the new command joins the list that must run, unconditionally, in every `verify` run, with two controls: the step made conditional, and the step removed.
- `infrastructure/terraform/api-compute.guard.test.mjs`: the import error now names both libraries and the one command that builds them.
- `docs/ops/ci-cd.md`: the documentation-only description names both builds.

## How it was checked

In sealed sandbox jobs, on a clean copy of this branch with no built output, with the image built from `main` at `27904282` (lockfile match):

- **The failure reproduced.** `main`'s sequence (`pnpm --filter @telesphoros/shared-types build`, then `pnpm test:infra`): exit 1, 562 of 563, the same missing `@telesphoros/ai-service/dist/index.js`.
- **The fix.** The same copy, after `pnpm --filter @telesphoros/ai-service build`: `pnpm test:infra` exit 0, 586 of 586 (the file-level failure had hidden the tests behind it).
- `pnpm test:ci-config`: 258 of 258. `pnpm check:workflows`: 5 of 5.
- **The new rule can fail.** With the step deleted from `ci.yml`, `scope.test.mjs` reports 2 failures naming it; with the step back, 27 of 27.
- **The full path.** The `verify` job's run steps in order, with the new step (without the install and `smart-pilot test:ig`, which need the network): all 12 passed.

## Not covered by this pull request's own run

This pull request changes a workflow, so its own `verify` takes the full path, where "Production builds" has already built everything. The documentation-only path is exercised by the next documentation-only run, #545's re-run.

## Follow-up outside this repository

The local loop's list of `verify` steps (`tests/tele_verify.py` in the sandbox pilot) has to gain the new command, or its `verify` tier gives no verdict.
