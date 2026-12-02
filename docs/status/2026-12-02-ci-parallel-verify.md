# CI Slice C: in-job parallelism inside verify (0 extra runners)

Date: 2026-12-02

## What changed
- Added `.github/ci/run-parallel.mjs` (and unit/CLI tests in `.github/ci/run-parallel.test.mjs`): a fail-closed in-job parallel task runner that executes `label :: command` lines concurrently under `bash -e -o pipefail`, emits grouped GitHub Actions logs (`::group::...::endgroup::`) with per-task durations and exit status, and exits `1` if any task fails or is signalled.
- Updated the `verify` job in `.github/workflows/ci.yml` to run `Production builds` (`pnpm build`) first so every `dist/` directory is populated without write races, then execute the seven independent heavy checks (`Typecheck`, `Lint`, `Workspace tests`, `Demo users and verify-script reports`, `Published FHIR Genomics IG validation`, `Frontend chunk budget`, `Knowledge directory loads under production rules`) concurrently in `Parallel heavy checks`, and finally execute the three unconditional guards (`pnpm test:infra`, `pnpm test:ci-config`, `pnpm check:workflows`) concurrently in `Unconditional guards (infra, CI config, workflows)` on every PR including docs-only runs.
- Updated `.github/ci/scope.test.mjs` (`HEAVY_STEPS`, `PARALLEL_HEAVY_COMMANDS`, `verifyStepProblems`, and mutation controls) to pin both the heavy parallel tasks and the unconditional guards without weakening any assertion.

## Why
- On GitHub Free public repositories (20 concurrent standard runners), a `merge_group` run already schedules 18 CI jobs. Running independent checks concurrently inside the existing 4-core `verify` runner cuts `verify` wall time from ~5.8–6.1 min toward ~3.5 min with zero additional runners and no change to required check names or coverage.

## Verification
- Local: `node --test .github/ci/run-parallel.test.mjs`, `pnpm test:ci-config`, `pnpm check:workflows`, `pnpm status:index`.
- Hosted Linux CI: full `verify`, `database-and-storage`, `browser`, `secret-scan`, and `image` checks on the PR.
