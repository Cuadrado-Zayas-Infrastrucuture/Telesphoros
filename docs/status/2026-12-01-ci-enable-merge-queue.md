# CI: add merge_queue rule to main branch ruleset

Date: 2026-12-01

## What changed
- Added the `merge_queue` rule (`MERGE`, `ALLGREEN`, batch size 1–5, 1-minute wait, 45-minute check timeout) to `.github/rulesets/main.json` now that the `merge_group:` trigger is live on `main` (PR #543).
- Added a guard in `.github/ci/guard.test.mjs` pinning the `merge_queue` parameters explicitly so API syncs cannot silently revert defaults.

## Post-merge action
- Sync the live GitHub `main` ruleset (`id: 25757909`) with `.github/rulesets/main.json`.
