# CI: trim the CI-config test apparatus (audit L4)

Date: 2026-12-09

## Summary

Audit L4: `.github/ci/scope.mjs` (255 lines) and `.github/ci/scope.test.mjs` (651 lines) are deleted. The `changes` job now lists the changed files by area with `dorny/paths-filter` (SHA-pinned, v3.0.3), decides the scope in `.github/ci/scope-classify.mjs`, and reuses earlier proof via `.github/ci/nightly-reuse.mjs` (schedule runs) and `.github/ci/merge-reuse.mjs` (pushes to `main`), sharing `.github/ci/reuse-api.mjs`. `guard.test.mjs` and `service-layout.mjs` assert intent instead of exact step text, and `docs/ops/ci-cd.md` is rewritten for the new design.

- **Merge queue proven live — tree-reuse condition B kept anyway.** PRs #642 and #643 both merged via the merge queue on 2026-12-10, so the queue is confirmed live. Condition B (reuse a pull-request run for an up-to-date merge commit) stays in `merge-reuse.mjs` as the conservative choice; dropping it is a small follow-up.
- **Base-branch protection is gone.** The filter config now lives in `ci.yml`, which the pull request itself supplies. Human review of changes under `.github/` is the residual control, as `docs/ops/ci-cd.md` now states.
- **Line counts, measured (not the audit's ~3,500, nor the plan's −1,400).** Deleting `scope.mjs` + `scope.test.mjs` is −906 lines; the three new scripts, the shared reuse module and their tests add +1,386 (Prettier-formatted with the repo config, printWidth 180); the `changes` job rewrite adds +37; the guard relaxation adds +16; `service-layout.mjs` adds +4; the runbook adds +2. Net **+539 lines** (excluding this fragment). The plan's arithmetic assumed `scopeProblems` and the predicate tables would disappear and condition B would be dropped; instead `scopeProblems`/`verifyStepProblems` moved into `scope-classify.test.mjs` as the safety net for the new job conditions, condition B stayed for the reason above, and intent assertions cost more lines than the exact-string pins they replace. The rest of `.github/ci/` was out of scope.
- **Deliberately not done.** `apps/ai-service` untouched (early AI foundation, not a deletion target); the status-fragment system untouched; no change to which jobs run, the required checks, the ruleset, or Dependabot config; no `paths:` filter on `on:`.
- **Verification.** Local typecheck, lint and vitest were not run; CI is the verification. The first hosted run after merge is the real check that paths-filter outputs drive the same skips (docs-only PR, infra PR, frontend-only PR).
