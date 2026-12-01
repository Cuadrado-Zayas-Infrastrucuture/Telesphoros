# CI Slice A: Merge Queue trigger, parallel service-worker, and area-aware scoping

Date: 2026-12-01

## What changed
- Added the `merge_group:` trigger to `.github/workflows/ci.yml` so GitHub Merge Queue batches can run the complete CI workflow on `main` once the founder enables the `merge_queue` rule on the `main` ruleset.
- Extended `.github/ci/scope.mjs` post-merge tree reuse to accept a completed, all-green `merge_group` run for the exact landed commit on `main`, avoiding redundant post-merge full reruns.
- Extracted `service-worker` out of `database-and-storage` into its own parallel isolated producer job (with its own PostgreSQL 16 container, Moto emulator, shared 30-minute deadline watchdog, and `service-worker-<attempt>` completion artifact), turning `database-and-storage` into a fast joining and verification gate.
- Added the fail-closed `services` scope output in `.github/ci/scope.mjs` (`outsideServicePath`: `apps/frontend/`, `specs/`, and `docsPath`) so frontend-only PRs skip backend/worker service tests while keeping full `verify` + `browser` + `secret-scan` (and running all service profiles in `merge_group` and nightly runs), and included `docs/ops/staging-expected.json` in `docsPath` (still guarded by `test:infra` and `test:ci-config`).
- Updated `.github/ci/service-layout.mjs`, `.github/ci/service-evidence.mjs`, `.github/ci/service-isolation.test.mjs`, `.github/ci/scope.test.mjs`, and `docs/ops/ci-cd.md` with matching positive and negative controls.

## Post-merge follow-up
- After this PR lands on `main`, enable the `merge_queue` rule in the live GitHub `main` ruleset (`id: 25757909`) and sync `.github/rulesets/main.json`.
