# Dormant Worker Dry-Run Consumer for pgx.retroactive-reinterpret

Date: 2026-12-08

## Summary

Added the dormant, read-only dry-run worker consumer for `pgx.retroactive-reinterpret` in `apps/worker` while preserving all `boundaries.test.ts` import and table-name pins and keeping it unregistered in `main.ts` until migration and clinical sign-off.

- **Worker Contract (`apps/worker/src/deps.ts`):** Added optional `ReinterpretationCandidate` and `loadReinterpretationCandidates?` to `JobData`.
- **Dry-Run Handler (`apps/worker/src/handlers/pgx-retroactive-reinterpret.ts`):** Added `pgxRetroactiveReinterpretDryRunJob(deps)` enforcing `dryRun === true` (non-retryable `dry-run-only` fail-closed refusal otherwise), abort-signal safety (`handler-aborted`), deterministic diff classification via `classifyReinterpretationDiff`, provenance-stamped FHIR `DetectedIssue` construction via `buildReinterpretationDetectedIssue`, and PHI-safe summary logging.
- **Tests (`apps/worker/src/handlers/consumers.test.ts`):** Added unit tests covering dry-run classification/zero-noise counting, `dryRun: false` refusal, and mid-batch abort handling; verified all 52 `boundaries.test.ts` pins remain green.
