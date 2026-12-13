# Release scripts consolidation (audit L5)

Date: 2026-12-09

## Summary

Audit L5, safer version: the 11 shell scripts in `scripts/staging/release/` are now one entry point, `release.sh`, with a subcommand per step, plus the shared helpers in `lib.sh` (11 files to 2). Every step is behaviour-identical — same checks, same order, same failure behaviour — only the invocation changed, from `<step>.sh` to `release.sh <step>`.

- **Consolidated:** `claim.sh` to `release.sh claim`, `plan.sh` to `release.sh plan`, `apply.sh` to `release.sh apply`, `apply-run.sh` to `release.sh apply-run` (internal, started detached by `apply` exactly as before), `image.sh` to `release.sh image`, `migrate.sh` to `release.sh migrate`, `prune-snapshots.sh` to `release.sh prune-snapshots`, `verify.sh` to `release.sh verify`, `frontend.sh` to `release.sh frontend`, `state-backup.sh` to `release.sh state-backup`. Each body is the old script verbatim apart from its usage string, its "next step" hints, and the two cross-step calls (`apply` to `apply-run`, `migrate` to `prune-snapshots`), which now call `release.sh` as a subprocess so a step's failure still stops only that step.
- **Kept:** `lib.sh` as the shared library (one message line updated: the claim hint now says `release.sh claim take`). The plan-logic `.mjs` modules and the gate tests are kept; the three gate-test files (`release-scripts.test.mjs`, `release-steps.test.mjs`, `release-after.test.mjs`) only change how they invoke the scripts (`run('release.sh', ['plan', ...])`), with every assertion preserved.
- **Docs:** the runbook (`docs/ops/staging-release.md`) is rewritten for the subcommands, and the command lines in `help-model-switch.md`, `medication-fence-transitions.md`, `synthetic-assessment-switch.md`, `agent-policy.md`, `team-access.md` and `observability-and-backups.md` are updated to match.
- **Not verified by a release run:** these steps are unexercised (no real release has run them), so the consolidation is verified by CI/gate tests only. Local typecheck/lint/tests were not run; CI is the verification.
- **Follow-up for the founder:** `release.sh` is pushed through the API, which cannot set the executable bit, so it may land non-executable; after merging, run `chmod +x scripts/staging/release/release.sh` in a local checkout and commit the mode, or confirm the bit survived.

## Fixes after the first push

- **Missed gate-test file:** `lambda-build.test.mjs` (imported by `infrastructure/terraform/guard.test.mjs`) also executes the release scripts by name and was not retargeted in the first push, so the `verify` job failed with `plan.sh: No such file or directory`. Retargeted the same way as the other three gate-test files (`release.sh plan/claim/apply`, 6 `run()` calls), plus the remaining `claim.sh` hint in `lib.sh` and two stale comments naming the old scripts. A repo-wide sweep found no other live caller of the deleted scripts; the remaining mentions are comments, test names, and docs prose.
- **Bundled unrelated fix:** Trivy reported HIGH CVE-2026-136270 in `libc6` (`2.36-9+deb12u14`, fixed in `2.36-9+deb12u15`) in the image job. This PR touches no Dockerfile, but the gate blocks every PR until the base is patched, so the pinned `libc6`/`libc-bin` versions in `infrastructure/docker/api.Dockerfile` (and the matching pins in `infrastructure/docker/guard.test.mjs`) were bumped to `2.36-9+deb12u15`. No Node version bump, no other package changes.
