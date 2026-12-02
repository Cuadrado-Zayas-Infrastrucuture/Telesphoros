# CI verify concurrency cap (--concurrency 2)

Date: 2026-12-02

## What changed
- Added `--concurrency <N>` support (`parseConcurrency` + bounded worker pool) to `.github/ci/run-parallel.mjs` with unit and CLI tests in `.github/ci/run-parallel.test.mjs`.
- Updated `.github/workflows/ci.yml` (`verify` job) to pass `--concurrency 2` to both `Parallel heavy checks` (ordered longest-first: `Workspace tests`, `Lint`, `Published FHIR Genomics IG validation`, `Typecheck`, then the three fast checks) and `Unconditional guards (infra, CI config, workflows)`.

## Why
- Measuring PR #552 and post-merge `merge_group` run `46894902015` showed that unbounded 7-way concurrency on a 4-core `ubuntu-24.04` runner caused CPU/memory thrashing (`Workspace tests` 105s → 317s, `Lint` 48s → 242s, `Typecheck` 31s → 170s, `FHIR IG` 38s → 159s), regressing `verify` from ~5.8 min to 7m 41s.
- Bounding concurrency to 2 keeps at most two CPU-heavy processes sharing the 4 cores at once while preserving 0 extra runners and identical check coverage.

## Verification
- Local: `node --test .github/ci/run-parallel.test.mjs`, `pnpm test:ci-config`, `pnpm check:workflows`, `pnpm status:index`.
- Hosted Linux CI: full `verify` and required checks on this PR, comparing live `verify` duration against the 7m 41s baseline.
