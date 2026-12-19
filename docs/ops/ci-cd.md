# CI and branch protection

What runs on every pull request, what `main` requires before a merge, and the exact steps to turn that protection on.
Synthetic data only: no CI job has cloud credentials, and nothing is deployed from CI (see [deployment.md](deployment.md)).

**Reading order.** This page is long because it keeps dated acceptance records. The parts that describe CI as it is now: [the jobs](#the-jobs-githubworkflowsciyml), [what each required check does now](#required-checks-what-each-does-now) (which checks run on your pull request), [branch protection](#branch-protection-githubrulesetsmainjson), [other automation](#other-automation) and [running the same checks locally](#running-the-same-checks-locally). The sections headed with a pull request number and a date (`#162`, `#160`, `#151`, "Merged acceptance and superseded drafts") are history: each speaks for its own date and is not edited. The command-by-command test matrix, with what each skips, is in [database.md](../database.md#verification-matrix).

## The jobs (`.github/workflows/ci.yml`)

Runs on every pull request and on every push to `main`. A newer push to the same pull request cancels the older run;
runs on `main` are never cancelled. The workflow has read-only repository permissions and no job uses a secret.
A first job, `changes`, decides how much of the rest a run must do (next section); it is not a required check.

| Job | Required | What a green result proves |
| --- | --- | --- |
| `verify` | yes | Typecheck and lint pass; the unit and API suites pass on the in-memory store; everything builds; the frontend stays inside its chunk budget; the real `knowledge/cpic` directory loads under **production** rules (nothing synthetic or unreviewed); the Terraform security tripwire (`pnpm test:infra`), the CI-configuration tripwire (`pnpm test:ci-config`) and the agent workflow pack checker (`pnpm check:workflows`) pass |
| `database-and-storage` | yes | Joining gate: every **expected** isolated backend profile succeeds (memory and PostgreSQL + S3 on a pull request or push; all three in the nightly, `merge_group`, and whenever the scope is in doubt), their current-checkout recovery records validate (six, or nine for three profiles), and `service-worker` succeeds with its verified completion bundle, all within one shared 30-minute run-attempt budget. Native failures and missing-service notices fail the gate |
| `service-memory`, `service-postgres`, `service-postgres-s3`, `service-worker` | through the joining gate | Isolated producers running in parallel, each on its own PostgreSQL 16, Moto and runner filesystem. The three backend profiles run the backend command, sharded in three; the memory profile leaves the database and S3 specs that do not depend on the storage profile to PostgreSQL + S3 (see [below](#isolated-service-profiles-and-the-joining-gate)); `service-worker` runs the complete `@telesphoros/worker` suite in parallel instead of serially inside `database-and-storage`. `service-postgres` runs in the nightly, `merge_group`, and when its own inputs change |
| `browser` | yes | The login flow and pages, driven by Chromium at 375 px and 1280 px against the fake identity provider (test only), the built API and the built frontend. Then the investor demo suite (`pnpm test:product-demo:ci`, [investor demo](../investor-demo.md)) against a freshly started owned synthetic stack: its own PostgreSQL 16 cluster from the runner image, the pinned Moto, the built API and the demo build, stopped through its own teardown. The login-flow suite's API runs on the in-memory store, which has no ledger: there the patient demographics, medications, follow-ups and structured-record routes answer 503 by design (`apps/backend/src/storage/storage.module.ts`), so a patient page there shows its "identity could not be loaded" state (`e2e/patient-identity-unknown.spec.ts` tests it), and a test that needs the normal page answers the demographics read itself; those routes are browser-tested on PostgreSQL by the nightly, advisory `e2e-storage` suite (below). Temporarily (`PRODUCT_DEMO_TEARDOWN_FAILURE=warn`, from 2026-11-21): about one run in four that teardown exits non-zero after every test passed; until the cause is fixed, that one case is a warning annotation carrying the launcher's reason, while a failed test, a stack that never starts or one that does not stop still fails the check. On failure, traces and screenshots are kept 7 days |
| `terraform` | yes | `terraform fmt -check`, `init -backend=false`, `validate`, then `terraform test`: an offline plan of the whole root under each deployment profile with every provider mocked (what each profile builds, what it refuses, that the default variables plan). No credentials; nothing is created or applied, and it does not prove AWS accepts the plan |
| `secret-scan` | yes | gitleaks over the **full git history** (rules and the one named allowlist entry in `.gitleaks.toml`) |
| `image` | yes | Build/scan and synthetic TLS/provisioning/migration/two-task containment rehearsal; proves the scanned image is the OCI archive's image; rehearses the release (`release-rehearsal.sh`: local registry, throwaway key, no public network); no registry push or AWS proof |
| `release-image` | no (runs after merge) | INF-03. On a push to `main` only, after `image`: pushes that job's archive to ECR **without a rebuild**, checks ECR kept its digest, signs the digest with the KMS image-signing key (no transparency log), verifies it. **Skipped until the founder sets the repository variables** below |
| `terraform-lint` | yes | tflint with the AWS ruleset. Same skip condition as `terraform` |

A green run is evidence about the code at that commit. It is not evidence about AWS: Terraform is applied by hand, to synthetic staging only ([environments.md](environments.md)).

### Skipping work: what is proved

GitHub Actions minutes are a budget, so a run does not repeat work whose result is already proved. The `changes` job lists the
changed files by area (`dorny/paths-filter`, pinned by SHA in `ci.yml`), decides the scope in `.github/ci/scope-classify.mjs`,
and, for a nightly or a push to `main`, asks `.github/ci/nightly-reuse.mjs` or `.github/ci/merge-reuse.mjs` whether an earlier run
already proved this commit. It writes six outputs; every other job reads only those:

- `heavy`: `browser` runs and `verify` runs all of its steps (service jobs also require `services` not to be `'false'`).
- `guards`: `verify` runs at all. With `heavy` false it runs only `pnpm test:infra`, `pnpm test:ci-config` and `pnpm check:workflows` (below).
- `terraform`: `terraform` and `terraform-lint` run.
- `postgres`: the standalone `service-postgres` profile runs and the joining gate expects all three backend profiles.
- `archive`: the `image` job runs (it also feeds `release-image`, so it is kept whenever the release variables are set).
- `services`: the isolated backend/worker service jobs (`service-memory`, `service-postgres-s3`, `service-worker`) and `database-and-storage` run; false on pull requests when every changed path is outside the backend/worker surface (`apps/frontend/`, `specs/`, and `docsPath`). `merge_group` batches and the nightly always run everything.

`secret-scan` never waits for `changes` and is never skipped: it scans every commit, and a secret can sit in a skipped file.
Every doubt resolves to "run everything". If `changes` itself fails, the other jobs run anyway (`needs.changes.result == 'failure'`
is an arm of their condition, and `!cancelled()` stops GitHub adding an implicit `success()`), so a broken decision costs minutes,
never coverage. The decision logic lives in those three small scripts, not in the jobs' `if:` lines, so that no required job's condition reads the event or the
branch: a `merge_group` batch has no pull request, and a condition that assumed one would skip or hang a required check.

**Tree reuse after a merge (push to `main`).** Either a completed, successful `merge_group` run of `ci.yml` in this repository already verified the exact landed commit `M` with all seven required checks succeeding (condition A, `.github/ci/merge-reuse.mjs`), or the ruleset's up-to-date merge commit `M` (parents `B` and `P`, `tree(M) == tree(P)`, `P` contains `B`) matches a completed, successful `pull_request` run at `head_sha` `P` where every required check succeeded (allowing `terraform`, `terraform-lint`, `image`, or `database-and-storage` to have been skipped only when `B..M` would skip those exact same checks on this push too). That second condition (condition B) is kept only because the merge queue's live state is unverified: the rule is pinned in `.github/rulesets/main.json` and the `merge_group` trigger is live, but the last repo record of syncing the live ruleset is a 2026-12-01 founder follow-up (live ruleset id `25757909`) with no completion record, so a merge that bypassed the queue would otherwise lose the reuse entirely. Once the live ruleset is confirmed to carry the `merge_queue` rule, condition B is a small deletion in `merge-reuse.mjs`. A diff that cannot be read keeps the strict rule.

When the proof holds, the push run still runs `secret-scan`, and `image` only while the release variables are set. The step
summary of `changes` names the merge-queue or pull-request run that supplied the proof. When it does not hold (a stale branch merged by an
admin, a squash merge without a `merge_group` run, an API error, a missing run) the push run is the full run it always was. The lookup uses the job token with
`actions: read`, the permission the service jobs already hold; no top-level permission changes.

**Documentation and ops-facts only (pull requests and pushes).** When every changed file is `docs/**/*.md`, a `*.md` in the repository root, or `docs/ops/staging-expected.json`, `heavy`,
`terraform`, `archive` and `services` are false and `guards` is true: `verify` still runs and reports, but only its `test:infra`, `test:ci-config` and `check:workflows`
steps (after the install and the builds of `@telesphoros/shared-types` and `@telesphoros/ai-service`, which `test:infra` needs: it loads the backend's configuration loader, and the loader imports both from their built output), and the other required checks report as skipped. The rule is that narrow on purpose, from what the repository's
own tests read: `knowledge/lab-report-reader/v2-handoff/ORIGIN.md` is read by a backend test, and `docs/` also holds JSON results and PNG
previews that are not documentation. The only code that reads documentation is `test:infra` (`docs/ops/break-glass.md`,
`docs/ops/staging-plan-review.md`, `docs/ops/staging-expected.json`) `test:ci-config` (`docs/status/`, `CLAUDE.md`, and `docs/ops/environments.md` against `docs/ops/staging-expected.json`) and `check:workflows` (`docs/engineering/workflows.md`), which is why those three stay. The `verify` job's step conditions are the control now: the three guards run on every pull request, including documentation-only ones, and `scope-classify.test.mjs` refuses any other conditional `verify` step.
A new `verify` step that carries an `if:` must join `HEAVY_STEPS` in `scope-classify.test.mjs` in the same change: the guard refuses any
other conditional step.
The changed files come from `paths-filter`: on a pull request it reads them from the API, on a push it diffs against the previous commit. Renames are listed as a delete plus an add, so moving a
code file into `docs/` is not documentation only. A `merge_group` run always runs everything.

**No infrastructure change (pull requests and pushes).** `terraform` and `terraform-lint` are skipped when the `terraform` filter in
`ci.yml` (`dorny/paths-filter`: `infrastructure/`, `.tflint.hcl`, `.github/`) matches no changed file. Their only inputs are the two Terraform roots, `infrastructure/lambda/` and
the workflow. Other jobs are **not** filtered by area: `apps/worker/src/deploy-contract.test.ts`, `scripts/staging/*.test.mjs` and
`scripts/local-storage/cors.cjs` read files under `infrastructure/`, so an infrastructure change still runs `verify`, `browser` and the
service path.

**How GitHub treats a skipped required check.** GitHub's page "Troubleshooting required status checks" (read 2026-10-22) says a job skipped
by a job-level condition reports "Success", which satisfies a required check, and that a whole workflow that does not start (a `paths:`
filter on `on:`) leaves its checks pending, which blocks the merge. This design therefore filters inside the workflow, never in `on:`. It was not checked
against this repository's ruleset on a real pull request because hosted CI is stopped until the October minutes reset; the first hosted run is that check. A skipped job that `needs` a failed job is
also skipped and also reports success, which is why every job here carries `!cancelled()` and the `changes`-failed arm.

**Who decides the scope.** The filter config lives in `ci.yml` itself, which the pull request under review supplies, and the decision
code (`.github/ci/scope-classify.mjs`, `.github/ci/nightly-reuse.mjs`, `.github/ci/merge-reuse.mjs`) is the checked-out copy: there is no
base-branch protection any more, because the old `scope.mjs` read its decision code from the base branch (`git show $BASE_SHA:.github/ci/scope.mjs`)
and that script is deleted. A pull request that edits the filter config or a scope script can therefore skip its own required jobs, exactly as
a pull request that edits `ci.yml` itself always could (for example by giving a job `if: false`, which reports success).

What this does not close: a pull request still supplies the workflow file GitHub runs, so it can edit `ci.yml` itself, for example give a
job `if: false`, which reports success. Only human review of changes under `.github/` stops that. With one maintainer and zero
required approvals, the maintainer's own review is that control. Before the repository is public, require maintainer approval for
workflow runs from outside contributors, and add a second reviewer for `.github/` when there is one.

**Draft pull requests.** A draft runs nothing. The `changes` job is skipped for a draft (`github.event.pull_request.draft != true`, the one
place a draft is recognised), so every job that needs it is skipped, and `secret-scan` is skipped because it runs unless `changes` was
skipped. A skipped job costs no minutes. `ready_for_review` is in the `pull_request` types, and marking a draft ready is what starts the
real run at the same head: without it, the draft's skipped checks, which report success, would be the only ones on that head.
Nothing else is run "to mark ready": GitHub does not need a check to convert a draft.

**Known window (draft marked ready).** Between the click and the moment the new run creates its queued checks (seconds), the head carries
the draft's skipped checks, which satisfy the required ones. A merge in that gap would merge a head no run has verified. With one
maintainer and strict up-to-date checking the practical risk is a person merging within seconds of marking ready. The merge queue would close it
(a queued batch runs the whole workflow, so a skipped pull-request check could no longer decide a merge), but whether it is actually enabled
is unverified: the `merge_queue` rule is pinned in `.github/rulesets/main.json` and the `merge_group` trigger is live, yet the last repo
record of syncing the live ruleset is a 2026-12-01 founder follow-up (live ruleset id `25757909`) with no completion record, and the
earlier claim that merge queues were unavailable rested on private-repository Enterprise Cloud pricing, which does not apply to this public
repository. Until the live ruleset is confirmed: mark ready, then wait for the checks to appear.

**Nightly (all three backend profiles).** The standalone `service-postgres` profile (PostgreSQL store, in-memory object store) no longer runs on pull
requests: memory and PostgreSQL + S3 do, and between them they exercise the database specs, the PostgreSQL store and the S3 protocol; what
only the standalone profile adds is that exact pairing, plus three steps only it runs (the reader-engine re-measure, the demo seed and the
fixture-lifecycle regressions). A pull request or push that changes an input of those steps (`postgresPath` in `.github/ci/scope-classify.mjs`: the
test-fixture and local-review scripts, `check-without-reader.sh`, the migrations, and the backend test helpers for fixtures, deadlines and the reader
engine) runs the standalone profile too, so a break there is red on that pull request instead of in the next nightly. A `schedule` run (07:41 UTC, 03:41 in Puerto Rico) and a manual `workflow_dispatch`
run execute the whole workflow with all three profiles, so `main` is still proved in full every day it changes. A scheduled run is skipped when an
earlier scheduled run already passed all seven required checks and `service-postgres` at the same commit of `main` (`.github/ci/nightly-reuse.mjs`); a manual run is never skipped.
The nightly shares the concurrency group of pushes to `main` (`cancel-in-progress` is false for it), and GitHub keeps one running and one
queued run per group, so a queued nightly can be replaced by a queued push run or the reverse; the early hour makes that unlikely. Its cost is
a knob: the cron line in `ci.yml`.

What this does not do: it does not make `main`'s checks "green by assumption". The required checks bind to pull requests; the push
run exists to catch drift, and it still runs in full whenever the proof is missing.

Expected effect: the post-merge push run (about 40% of runs, measured by the report that prompted this) drops from ten jobs to
`changes`, `secret-scan` and, while armed, `image`. That is an estimate from job counts and the durations recorded below, not a
measurement; real minutes can only be read from the first hosted runs after the change.

### Required checks: what each does now

Before this change every required check ran in full on every pull request and every push to `main`. "Skipped" below means the job is skipped by a
job-level condition and reports success to the ruleset (see "How GitHub treats a skipped required check").

| Check | Pull request, code | Pull request, docs only | Draft pull request | Push to `main`, tree proved | Push to `main`, not proved | Nightly / manual |
| --- | --- | --- | --- | --- | --- | --- |
| `verify` | all steps | install, `test:infra`, `test:ci-config`, `check:workflows` | skipped (no run) | skipped | all steps (docs only: reduced) | all steps |
| `database-and-storage` | gate over memory + PostgreSQL + S3 | skipped | skipped | skipped | gate over memory + PostgreSQL + S3 | gate over all three profiles |
| `browser` | runs | skipped | skipped | skipped | runs | runs |
| `terraform` | runs if infrastructure, `.tflint.hcl` or `.github/` changed, else skipped | skipped | skipped | skipped | as for a pull request | runs |
| `secret-scan` | runs | runs | skipped | runs | runs | runs |
| `image` | runs unless every changed path is outside the image (`outsideImagePath` in `.github/ci/scope-classify.mjs`: frontend, ai-service, smart-pilot, fhir-utils, terraform, lambda and other non-image areas, specs, docs markdown) | skipped | skipped | runs only while the release variables are set | as for a pull request, and always while the release variables are set | runs |

A scheduled run is skipped entirely when an earlier one already passed everything at the same commit.

### Documentation merge and post-merge CI (#162, 2026-10-17)

[PR #162](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/162) merged as [c18c50387573ac727596c070e1b4356fab83991e](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/commit/c18c50387573ac727596c070e1b4356fab83991e), whose tree matches reviewed/published documentation head 808147c. Its 37 insertions across STATUS and this runbook preserved all existing text. Application code, assertions, tests, profile commands, dependency pins, cleanup and shared-budget controls were unchanged.

Automatic [main run 39085190419, attempt 1](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/39085190419) passed all six required checks named above and all ten jobs. The head, every checkout log and all completion receipts identify the exact main merge; commit check-run results match GitHub Actions app 15368 and this main run. Successful [PR run 39084236228](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/39084236228) is separate pre-merge evidence.

| Complete #162 main-run profile | Passed / skipped / failed tests | Passed / total suites | Whole job |
| --- | --- | --- | --- |
| memory, including database/S3 specs | 2,226 / 253 / 0 | 158 / 169 | 8m14s |
| PostgreSQL | 2,458 / 21 / 0 | 167 / 169 | 9m55s |
| PostgreSQL + S3 | 2,478 / 1 / 0 | 169 / 169 | 12m06s |
| worker in the joining gate | 125 / 0 / 0 | 13 / 13 | 2m26s joining job; 69.204 s producer |

Each backend profile accounts for 2,479 tests / 169 suites with unchanged intentional skips and no missing required service tier. All six fixture lifecycle parent controls passed, including eight real construction-failure cases. Expected timeout children retained failure; parents verified database/session reclamation and preservation of an unrelated fixture. All 125 worker tests passed, including SIGTERM readiness, held-signal shutdown acknowledgement, drain without new claims and release/takeover of unfinished work. Native evidence also records 137 CI controls, 96 infrastructure controls, 140 browser tests (108 + 30 + 2), and the FD-7a policy producer's natural exit 0 with one passing policy case.

Four completion receipts bind all three profiles and worker to this repository, run, attempt, head and checkout. All twelve producer-file hashes match; all nine recovery aggregates validate and match the gate's collected copies byte-for-byte. Both hosted all-profile F2/F3 validators and final worker/unchanged-evidence acceptance passed. All four service jobs passed deadline checks and Stop containers steps.

All receipts share the original **1,800,000 ms** run-attempt budget; setup and the joining job receive no fresh window. Times distinguish Puerto Rico (UTC−04:00) from producer UTC.

| #162 main-run service budget event | Puerto Rico, 2026-10-17 | UTC, 2026-10-18 |
| --- | --- | --- |
| Original run-attempt start | 21:05:23 | 01:05:23 |
| Shared deadline | 21:35:23 | 01:35:23 |
| Last service job complete, including teardown | 21:20:01 | 01:20:01 |

The full service path took **14m38s**, leaving **15m22s**; the joining job alone took **2m26s** and is not the end-to-end measurement. Compared with the successful PR run, main took twelve seconds longer end-to-end (14m38s versus 14m26s) and four seconds longer in the joining job (2m26s versus 2m22s). These are two individual observations of the same tree, not a performance benchmark.

**Evidence limits:** normal Linux/x64 completion and cleanup are evidenced. This run did not deliberately trigger actual hosted action cancellation or the 30-minute expiry boundary, and does not establish an independent post-VM process census. Results apply to merged c18c503, not separate active feature branches; CI acceptance grants no deployment or clinical approval. Earlier #160/#159, #151/#150 and local-stage records below remain unchanged as dated history.

### Fixture repair acceptance and superseded draft (#160, 2026-10-17)

[PR #160](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/160) merged as [22209afa2e94bddef4926a0c5a61f1b81c8d9ec6](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/commit/22209afa2e94bddef4926a0c5a61f1b81c8d9ec6), whose tree matches reviewed/published head `85dbb89`. The repair retains each case's pending fixture ownership, fences cancelled setup and unwinds failed construction while preserving original and cleanup errors. Existing assertions, profiles, hook deadlines, dependency pins and the shared service budget remain unchanged by the repair.

Automatic [main run 39081340588, attempt 1](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/39081340588) passed all six required checks named above and all ten jobs. Head and tested checkout both identify the exact main merge; commit check-run results match the required GitHub Actions app and this main run. The successful [PR run 39080466424](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/39080466424) is separate pre-merge evidence.

| Complete #160 main-run profile | Passed / skipped / failed tests | Passed / total suites | Whole job |
| --- | --- | --- | --- |
| memory, including database/S3 specs | 2,226 / 253 / 0 | 158 / 169 | 8m58s |
| PostgreSQL | 2,458 / 21 / 0 | 167 / 169 | 11m08s |
| PostgreSQL + S3 | 2,478 / 1 / 0 | 169 / 169 | 12m31s |
| worker in the joining gate | 125 / 0 / 0 | 13 / 13 | 2m36s joining job; 65.296 s producer |

Each backend profile accounts for 2,479 tests / 169 suites with unchanged intentional skips and no missing required service tier. All six fixture lifecycle parent controls passed, including eight real construction-failure cases. Expected timeout children retained failure and exited naturally; parent controls checked database/session reclamation and preservation of an unrelated fixture. All 125 worker tests passed, including SIGTERM readiness, held-signal shutdown acknowledgement, drain without new claims, and release/takeover of unfinished work. The hosted CI configuration suite passed **137 controls, zero failures/skips**.

Four completion receipts bind all three profiles and worker to this repository, run, attempt, head and checkout. All twelve producer-file hashes match; all nine recovery aggregates pass the existing validators and match the gate's collected copies. Both hosted all-profile F2/F3 validators, final worker/unchanged-evidence acceptance and all four deadline checks passed. Normal cleanup is evidenced by the lifecycle inventory controls and successful container-stop steps in all four service jobs.

All receipts share the original **1,800,000 ms** run-attempt budget; setup and the joining job receive no fresh window. Times show Puerto Rico time (UTC−04:00) and the producer's UTC timestamps.

| #160 main-run service budget event | Puerto Rico, 2026-10-17 | UTC, 2026-10-18 |
| --- | --- | --- |
| Original run-attempt start | 20:03:23 | 00:03:23 |
| Shared deadline | 20:33:23 | 00:33:23 |
| Last service job complete, including teardown | 20:18:35 | 00:18:35 |

The full service path took **15m12s**, leaving **14m48s**; the joining job alone took **2m36s** and is not the end-to-end measurement. **Evidence limits:** this successful run did not trigger actual hosted action cancellation or the 30-minute expiry boundary. Normal teardown and synthetic fixture controls do not establish an independent post-VM process census. These results apply to merged `22209af`; they grant no AWS deployment or clinical approval.

Draft [#159](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/159) was closed unmerged as superseded by #160 at **20:29:22 Puerto Rico time on 2026-10-17**, with a [comment linking the successful post-merge CI](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/159#issuecomment-6243732928). Its branch `fix/fixture-scope-main727-cleanup` remains at `1647e19bc66a3b2aa2126aa4039b29c7930932e5`. The eight files/modes and full patch match #160/main; the original #159 commit is not a main ancestor, so it was closed as superseded rather than merged. Its original failed CI remains a failure. The #150/#151 acceptance and earlier local-stage records below remain unchanged as dated history.

### Documentation merge and post-merge CI (#151, 2026-10-17)

[PR #151](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/151) merged as [c12c47a7e3865ffec7cdbaa7844aafa4b003041b](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/commit/c12c47a7e3865ffec7cdbaa7844aafa4b003041b), whose tree matches reviewed documentation head `2f879fa`. Its two-file documentation change preserves #150's application/CI snapshot, test files, profile commands, cleanup and shared 30-minute budget. The earlier #150 acceptance and superseded-draft record below remains unchanged.

Automatic [main run 39031051513, attempt 1](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/39031051513) passed all six required checks named above, with their GitHub Actions app bindings, and all ten jobs. Every checkout log and profile/evidence identity matches the exact main merge commit. The successful [PR run 39030205342](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/39030205342) is separate pre-merge evidence.

| Complete #151 main-run profile | Passed / skipped / failed tests | Passed / total suites | Whole job |
| --- | --- | --- | --- |
| memory, including database/S3 specs | 2,156 / 253 / 0 | 155 / 166 | 8m27s |
| PostgreSQL | 2,388 / 21 / 0 | 164 / 166 | 10m24s |
| PostgreSQL + S3 | 2,408 / 1 / 0 | 166 / 166 | 11m02s |
| worker in the joining gate | 123 / 0 / 0 | 13 / 13 | 2m17s joining job; 0m57s test step |

Each backend profile totals 2,409 tests / 166 suites. Counters, intentional skips and every passing suite filename match #151's pre-merge run and accepted #150 main. All nine recovery aggregates passed the unchanged schema, runtime, checkout and hash checks: 12 catalogue, 30 independent-recovery and 13 application-recovery controls per backend profile. Both all-profile validators and final worker/evidence acceptance passed. The hosted Linux CI configuration suite passed **111 controls, zero failures/skips**.

All four completion records bind this repository, run, attempt and exact main checkout to the same original **1,800,000 ms** budget. The joining gate and worker receive no new window. Every pre-checkout bootstrap, live-watchdog check and final clock check passed; service transfers and teardown completed before the deadline.

| #151 main-run service budget event | Puerto Rico, 2026-10-17 | UTC, 2026-10-17 |
| --- | --- | --- |
| Original run-attempt start | 08:03:45 | 12:03:45 |
| Shared deadline | 08:33:45 | 12:33:45 |
| Last service job complete, including teardown | 08:17:08 | 12:17:08 |

The full service path took **13m23s**, leaving **16m37s**. The joining job alone took 2m17s; it excludes the isolated profile work and is not the end-to-end measurement. These observed times do not guarantee future runner performance or lower billed compute.

Normal teardown logs record PostgreSQL container removal and `moto_server` termination in all four service jobs. Hosted synthetic controls passed for Moto preservation, failed/expired setup, unwrapped-action cancellation, detached children, resistant owners, heartbeat/process-scan errors, failed TERM escalation and Linux executable-permission handling. Seven JSON artifact archives matched GitHub's SHA-256 digests; retained gate metrics equal the corresponding profile producer bytes, and all ten saved job logs passed hash verification. Historical offline replay of the collector, final gate and both recovery validators passed without executing profiles or asserting a live local watchdog.

**Evidence limits:** the successful run finished before expiry; actual GitHub `Runner.Worker` cancellation at the 30-minute boundary was not triggered. Synthetic cleanup controls and recorded teardown operations do not constitute an independent post-VM process census. Pre-bootstrap platform provisioning cannot be cancelled by workflow code; it consumes the same acceptance clock. Bounded failure-cleanup grace grants no additional acceptance time. CI acceptance grants no deployment or clinical approval. These results apply to the merged #151 snapshot; separately prepared local changes require their own verification.

### Merged acceptance and superseded drafts

[PR #150](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/150) merged as [34d6093962d3d029aa3c6a4d8ec6be9b652a0c78](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/commit/34d6093962d3d029aa3c6a4d8ec6be9b652a0c78), whose tree matches reviewed head `7c35fe3`. Automatic [main run 38995941825, attempt 1](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/38995941825) passed all six required checks named above and all ten jobs, including the advisory lint job. The earlier [PR run 38994847278](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/38994847278) also passed; it is pre-merge evidence, not the main run.

| Complete main-run profile | Passed / skipped / failed tests | Passed / total suites | Whole job |
| --- | --- | --- | --- |
| memory, including database/S3 specs | 2,156 / 253 / 0 | 155 / 166 | 7m29s |
| PostgreSQL | 2,388 / 21 / 0 | 164 / 166 | 10m33s |
| PostgreSQL + S3 | 2,408 / 1 / 0 | 166 / 166 | 11m28s |
| worker in the joining gate | 123 / 0 / 0 | 13 / 13 | 2m25s joining job; 1m01s test step |

Each backend profile totals 2,409 tests / 166 suites. Counters, intentional skips and all passing suite filenames match the successful pre-merge run and the successful main baseline on the same application snapshot. No required profile or service was omitted. The hosted CI configuration suite passed **111 controls, zero failures/skips**. All nine recovery aggregates passed: 12 catalogue, 30 independent-recovery and 13 application-recovery controls per backend profile, plus both unchanged all-profile validators and final worker/evidence acceptance.

The four completion records bind this repository, run, attempt and exact main checkout to the same original **1,800,000 ms** budget. All bootstraps, live-watchdog checks, final clock checks, transfers and service teardown finished before the deadline. Times below show Puerto Rico time (UTC−04:00) alongside the producer's UTC timestamps.

| Main-run service budget event | Puerto Rico, 2026-10-16 | UTC, 2026-10-17 |
| --- | --- | --- |
| Original run-attempt start | 22:41:57 | 02:41:57 |
| Shared deadline | 23:11:57 | 03:11:57 |
| Last service job complete, including teardown | 22:55:55 | 02:55:55 |

The full service path took **13m58s**, leaving **16m02s**. The joining job alone covers a smaller share of the work. For a workload comparison, the successful [same-application monolithic main run 38985610382](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/actions/runs/38985610382) took 28m15s from run start to final service completion. These are observed elapsed times; they do not establish lower billed compute or guarantee future runner performance.

Normal teardown logs record PostgreSQL container removal and `moto_server` termination in all four service jobs. Hosted native synthetic controls passed for Moto preservation, failed/expired setup, unwrapped-action cancellation, detached children, resistant owners, heartbeat/process-scan errors and failed TERM escalation. Seven downloaded JSON artifact archives matched GitHub's SHA-256 digests; completion records and nine strict recovery aggregates bind the tested checkout, and retained gate metrics equal producer bytes. Historical offline replay of the collector, final gate and both recovery validators passed without executing profiles or asserting a live local watchdog.

**Remaining limits:** these successful runs finished before expiry; actual GitHub `Runner.Worker` cancellation at the 30-minute boundary was not triggered. Native controls use synthetic owners/children. Teardown logs record removal/termination operations, not an independent post-VM process census. Platform provisioning before bootstrap cannot be cancelled by workflow code, and bounded failure-cleanup grace grants no additional acceptance time. CI does not authorize deployment or clinical use.

Drafts [#146](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/146) and [#148](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/pull/148) were closed as superseded by #150 on 2026-10-17, with comments linking the successful main run. Their branches remain: `fix/ci-service-test-prerequisites` at `9904bd1` and `fix/ci-service-lifecycle` at `8af0b59`. Their changes were carried forward by content, not by merging the old draft commits. The prerequisite producer is unchanged; prior native preparation controls remain, workflow controls cover each isolated profile, and all six CI test files from #148 remain unchanged. #146's original `docs/verification/ci-service-test-prerequisites.md` remains historical material in [its commit](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros-Remastered/blob/9904bd1c3ff46ece562dfb4f8e5d7775966be190/docs/verification/ci-service-test-prerequisites.md).

### Choices worth knowing

- **Every GitHub Action is pinned to a full commit SHA**, with the version in a trailing comment. Tags can be moved; SHAs cannot.
  Dependabot opens the update PRs and changes both. `pnpm test:ci-config` fails on an unpinned action.
- **Node is pinned to an exact release** (`NODE_VERSION` in every workflow, currently 22.24.0), not a floating major, so a new
  runtime is a deliberate change. The report adapter's unavailable-value matcher checks the runtime's NFC at load and refuses to
  load if it differs from the verified list where it could change a result; if a new Node trips that, review the change before
  updating the list in `unavailable-matcher.ts`. `pnpm test:ci-config` fails if `NODE_VERSION` becomes a floating major or any
  workflow names another Node.
- **The one write permission: `id-token: write` on `release-image`** (INF-03, `specs/002-signed-image-release`). It lets that job prove to AWS, through GitHub's OIDC token, that it is this repository's `ci.yml` on `main` in the `image-release` environment, so no AWS secret is stored anywhere. Guards (`guard.test.mjs`, `supply-chain.test.mjs`, `release.test.mjs`) refuse any other write, and the trust policy (`signing.tf`) refuses any other caller. To turn the job on, after the AWS side is applied: create the **`image-release` environment** limited to `main` first (a job that names a missing environment creates an unprotected one), then set four **repository** variables from the Terraform outputs: `IMAGE_RELEASE_ROLE_ARN` (`image_release_role_arn`), `IMAGE_RELEASE_REGION`, `IMAGE_REPOSITORY_URL` (`api_repository_url`) and `IMAGE_SIGNING_KEY_ALIAS` (`image_signing_key_alias`). They must be repository variables, not environment ones: the job's `if:` reads the role variable before it enters the environment.
- **Permissions default to `contents: read`.** Only the four service jobs add `actions: read`, to read the current run attempt’s start time from GitHub’s REST API. The token is scoped to the first-step bootstrap; it is never passed to the watchdog child. No other job requests a write (the one exception is `release-image`'s `id-token`, above); checks are reported by the runner itself.
- **gitleaks is built from source** (`go install`, verified by the Go checksum database) rather than using the maintainers'
  GitHub Action, which requires a paid licence for organization repositories. The Go toolchain that builds it is an exact
  release (`go-version`), not `stable`.
- **Every other build input is pinned too** (audit finding INF-11; `.github/ci/supply-chain.test.mjs` checks every workflow file):
  the PostgreSQL service image by its multi-arch **digest** (one digest for every tier); Trivy's own binary (`version:` on
  `trivy-action`, so an action bump cannot change the scanner silently); and the Python test emulator by **hash**. Edit
  `.github/ci/requirements.in`, then regenerate `requirements.txt` with the `uv pip compile … --generate-hashes` command in
  its header; CI installs it with `pip install --require-hashes`. The local launcher reads its Moto pin from `requirements.in`.
  Nobody updates the service-image digest automatically (no Dependabot ecosystem covers workflow service containers): bump it
  by hand when the weekly rescan reports something worth it.
- **Only reviewed workflow files exist** (audit finding INF-17): `ci.yml`, `e2e-storage.yml` and `rescan.yml`. Adding one means changing
  `WORKFLOWS` in `supply-chain.test.mjs`, in review. A diagnostic workflow belongs on its own branch, never on `main`.
- **Every dependency cache is keyed by the file that decides its contents** (`cache.test.mjs` pins it): the pnpm store by `pnpm-lock.yaml` (explicit on all six jobs that install), pip downloads by the hashed `requirements.txt`, the Go build cache by `gitleaks.version`, the Playwright browser by its installed version. None is keyed by a workflow file, a commit or a run. GitHub lets a pull request read caches written on `main` but not those of another pull request, and with tree reuse a push to `main` no longer saves the pnpm and Playwright caches: the nightly (and any full run on `main`) does, so after a lockfile change merges, pull requests install cold until then.
- **Playwright's browser is cached** by OS, architecture and installed Playwright version; unrelated lockfile changes do not invalidate the browser download. System libraries and all browser tests still run. The pnpm store and pip downloads are cached by the setup actions.
- **gitleaks compilation inputs are cached** by setup-go (OS, architecture, resolved Go release and the hash of `.github/ci/gitleaks.version`, a one-line file holding the exact gitleaks pin; `cache.test.mjs` keeps it equal to the install command and the step name). There is no repository `go.sum`, so that file is the explicit dependency input. It used to be `ci.yml`, so every workflow edit discarded the cache. Source installation and the full-history scan run on both cold and warm caches.
- **Docker uses a scoped GitHub Actions layer cache** (`api-amd64-v1`), with bounded import/export waits and non-blocking export failures. Lock/workspace inputs are fetched before source is copied; the subsequent frozen install is offline. Both image exports, attestations, vulnerability scanning, and the runtime rehearsal remain mandatory. Cache restore misses rebuild normally; no test/scan result is cached. GitHub's branch/ref cache isolation applies, so a PR cache is not reusable by main. The existing cache storage limit is not raised.
- **The Terraform provider lock file is committed.** `versions.tf` constrains AWS to `~> 6.67`; the current lock selects AWS 6.68.0 and archive 2.8.1. Provider updates must preserve the reviewed lock/checksums and supported platforms; CI does not resolve an unreviewed newest 5.x provider.
- **Native GitHub code scanning and secret scanning are on.** They are repository settings, not files here. As read with
  `gh api` on 2026-10-30:
  - **CodeQL default setup** (configured 2026-10-23): languages `actions`, `javascript-typescript` and `python`, the
    default query suite, on standard runners, for pull requests, `main` and a weekly schedule.
  - **Secret scanning and push protection** are enabled. Validity checks, non-provider patterns and AI detection are off.
  - **Alerts:** 0 open code-scanning alerts out of 22 ever raised (7 fixed, six of them by PRs #9 and #10; 15 dismissed
    after the 2026-10-23 triage found none real). 0 secret-scanning alerts.

  CodeQL is **advisory**: the ruleset does not require it, so a new alert does not block a merge. Making it a gate is a
  ruleset change in its own pull request. gitleaks (`secret-scan`) stays the required secret gate.

  **INF-18 is superseded (founder decision 2026-10-30).** It was accepted on 2026-10-20 as a paid add-on for a private
  repository. The repository is public, where both tools are free, and both have run since 2026-10-23.

  To re-check, run both read-only commands; a setting is not proved off until they say so:
  `gh api 'repos/{owner}/{repo}' --jq .security_and_analysis` and `gh api 'repos/{owner}/{repo}/code-scanning/default-setup'`.

### Isolated service profiles and the joining gate

Successful shell completion rechecks the absolute deadline, then hands persistent setup services such as Moto to the job watchdog for later steps and final cleanup. Failed, signalled or expired shells still clean descendants and preserve failure/124 status. A late native zero cannot hand a service over. Watchdog heartbeat/inspection errors use the same bounded shutdown and final sweep as expiry; failed TERM attempts cannot bypass owner escalation. Persistent scan errors retain the last verified identities, with live PID/start/UID checks before signals. Unknown new processes cannot be discovered while inspection remains unavailable; bounded owner shutdown and known-process cleanup still run. Cleanup grace periods do not extend acceptance. See [lifecycle verification](../verification/ci-service-lifecycle.md).

The merged workflow replaces sequential backend profiles on one runner with three independent jobs. Each job installs the locked dependencies, starts its own PostgreSQL/Moto pair, verifies PostgreSQL 16 clients and OpenSSL, then runs the fresh shared-library producer introduced in #146 and preserved in #150. Only that successful producer exports the existing prepared marker to later steps; application hooks and consumer builds are unchanged.

Every backend profile sets `TEST_DATABASE_URL` and `TEST_S3_ENDPOINT`, so each one used to run every `test/db` and `test/object-storage` spec. Most of those specs never look at the profile, and ran the same way two or three times. The memory profile now sets `TEST_PROFILE_INDEPENDENT=skip`, and `apps/backend/jest.config.js` then leaves out the specs that `apps/backend/test/helpers/profile-independent.cjs` finds independent of the profile. A spec depends on the profile when it, or any file it loads through a relative import, reads `TEST_STORAGE` or `TEST_OBJECT_STORAGE` or loads `test/helpers/app.ts`; an import the walk cannot resolve or a computed `require()`/`import()` also counts as depending. On 2026-12-05 that left 98 of the 119 specs to PostgreSQL + S3, and the memory profile still ran 21: the recovery measurements the gate reads per profile, the specs that build the application, the PostgreSQL-only specs that skip themselves here, and `tls`. PostgreSQL + S3 runs under the same condition as the memory profile (`servicesCondition`, pinned by `service-layout.mjs`), so the left-out specs still run on every commit that runs the memory profile. The configuration refuses the switch together with `TEST_STORAGE` or `TEST_OBJECT_STORAGE`, and announces the skip on a `[jest] LEFT TO THE POSTGRESQL PROFILES` line, not `NOT RUNNING`. A developer's `pnpm test` does not set the switch and runs every spec. The walk follows relative imports only, so `profile-independent.spec.ts` pins the files outside the specs that read a switch; a new one is reviewed against the helper first.

The **entire service path shares one deadline**, GitHub’s current run-attempt `run_started_at` plus 30 minutes. A first-step watchdog is armed **before checkout or any user action setup**. The workflow materializes the canonical `.github/ci/service-deadline.mjs` module verbatim from one YAML anchor; aliases reuse it for the other three jobs. The image’s preinstalled Node runs only this built-in clock/process supervisor. Application commands still use the unchanged exact Node 22.24.0 and pnpm pins. `node .github/ci/update-service-deadline.mjs` refreshes the embedded source after an edit; configuration guards reject drift, a missing/optional/late bootstrap or a bypassing command.

The bootstrap reads the trusted attempt start with the existing read-only token, binds repository/run/attempt/head/checkout, and starts a separate watchdog before returning `armed=true`. Post-setup initialization verifies the real Git checkout and the live watchdog; it never resets that clock. Every later budget/evidence check requires a current heartbeat, the same owner and process start identity, and matching clock/source hashes. There is no stale relative download timeout. The watchdog remains active through setup, installs, direct download/upload actions, tests and post-action work; both profile and gate acceptance still recheck the deadline.

On Linux, an expected denial or disappearance during optional executable inspection retains readable core PID/start/UID identity for cleanup. Runner ownership still requires the verified executable and hosted ancestry; mutable process titles cannot authorize it. Core metadata failures and unexpected executable errors fail closed. Before a backend producer runs, all expected metric paths must be absent; new regular files must meet a same-filesystem timestamp/device fence and the existing schema, identity and hash checks. This avoids comparing coarse inode timestamps with a wall-clock sample without admitting stale outputs. See the [historical Linux-fix verification](../verification/ci-linux-process-evidence.md).

At expiry the watchdog cancels this job’s `Runner.Worker` with SIGTERM and terminates the job’s newly created runner-user processes, including separate sessions and reparented children. The selection is restricted to a dedicated standard Linux x64 GitHub-hosted VM with verified worker ancestry. PID plus start identity protects preexisting processes and PID reuse; the listener, other users and other job VMs are outside scope. The watchdog receives no token or caller environment and uses its own owner-bound lifetime instead of the runner tracking marker, so job orphan cleanup cannot remove it before its own detached-child cleanup finishes. Native wrappers additionally retain descendant identities across groups, freeze them before losing ancestry, and apply TERM followed by KILL. Failure exits remain failures; time expiry returns 124. Shutdown has a bounded cleanup grace (500 ms for children, up to five seconds for worker shutdown, then exact-owner KILL).

Initial VM provisioning, service-container startup and GitHub’s action-download preparation occur before workflow code can run. They consume the same clock, and an already expired attempt is refused by the first-step bootstrap. Workflow code cannot cancel platform work before that step. The existing 30-minute job caps remain as a second bound. If bootstrap cannot arm, retention actions are not launched. Failure artifacts remain seven-day, best-effort evidence within the active budget; they cannot extend it. The successful main run above establishes hosted bootstrap/live-watchdog acceptance, complete profiles, evidence transfers and normal teardown. Native controls cover interruption and detached cleanup; actual hosted cancellation at expiry remains untriggered. The [deadline-supervision verification](../verification/ci-service-deadline-supervision.md) records the earlier local stage.

The gate uses `if: always()` (skipped only when all three producers were skipped, which is the documentation-only, draft and proven-tree case) and explicitly requires every **expected** producer to be `success` and every other one to be `skipped`. The expected set comes from one place, `.github/ci/service-profiles.mjs`: memory and PostgreSQL + S3 only when the `changes` job succeeded and said `postgres == 'false'`; all three in every other case, including a failed, skipped or silent `changes`. The collector, the final acceptance and both recovery validators use the same set. GitHub can otherwise treat a skipped check as successful. It downloads only the current run’s attempt-suffixed profile artifacts, without merging directories or overriding repository/run, and fails on digest mismatch. Each profile bundle requires a completed test summary with unique passing suite records, the existing build-timing receipt, three strict synthetic recovery aggregates and SHA-256 hashes. Its manifest binds the run, attempt, head, checkout, shared deadline and completion time. Missing, extra, changed, stale or incomplete evidence fails before copying. Existing results cannot substitute for a download.

After collection the complete worker profile runs against the joining job’s fresh cluster and Moto. Both existing all-profile F2/F3 CLI validators remain mandatory and unchanged. Final acceptance rechecks the bundles, copied metrics, complete worker summary, dependency results, live watchdog and deadline. A metric emitted early by a timed-out profile is insufficient, even when all nine aggregates passed. Intentional test skips from existing profile discovery are recorded; a missing-service `NOT RUNNING` notice is always refused. Seven-day aggregate/timing retention and failure/cancellation logs remain; attempt suffixes prevent collisions with immutable artifacts on reruns. Re-running only failed jobs cannot reuse an earlier attempt’s successful profiles: a new acceptance attempt needs all three producers again.

The isolation change preserves the six required status names, ruleset, main-run cancellation, application test files/configuration, profile commands, coverage, locks and deployment behavior; CI regression controls were added. The three internal jobs are mandatory dependencies of `database-and-storage`, not advisory checks. Successful PR and main runs establish complete hosted profile/worker and recovery acceptance within the shared budget; elapsed timing includes setup, transfers and the joining job. The [isolation verification](../verification/ci-isolated-service-profiles.md), [deadline-supervision record](../verification/ci-service-deadline-supervision.md), [lifecycle record](../verification/ci-service-lifecycle.md) and [Linux-fix record](../verification/ci-linux-process-evidence.md) retain their original local-stage scope. Use the [merged acceptance record above](#merged-acceptance-and-superseded-drafts) for the later hosted results and remaining limits.

## Branch protection (`.github/rulesets/main.json`)

The file is a GitHub **ruleset** for the default branch. It is not active until someone with admin rights imports it.

| Rule | Setting | Why |
| --- | --- | --- |
| Require a pull request | on; **0 required approvals**; conversations must be resolved | Every PR is opened under the sole maintainer's account, so a required approval would be a permanent self-approval deadlock |
| Required status checks | `verify`, `database-and-storage`, `browser`, `terraform`, `secret-scan`, `image`, each bound to the GitHub Actions app | Another app cannot report a check by the same name |
| Code scanning results | tool `CodeQL`; alerts threshold `errors`; security alerts threshold `high_or_higher` (founder decision 2026-10-31) | A green `Analyze (...)` job only shows the analysis ran. This rule makes CodeQL's results exist before a merge, and refuses a pull request that adds an error-level alert or a high or critical security alert. Warnings and medium alerts still show on the pull request without blocking it. It is not a seventh status check, so the six names above and their guard are unchanged |
| Block force pushes | on | History on `main` is never rewritten |
| Block deletion | on | |
| "Require branch to be up to date" | **on** (founder decision 2026-10-19, security audit INF-05) | The checks must have run against the `main` the PR merges into. `main` is now contested (several sessions merge the same day), so a PR that was green against an older `main` is not evidence. Cost: after another PR merges, update the branch and wait for CI again before merging |
| Extra approval for unattributed changes | **off**, named explicitly in the file | A field the file leaves out takes GitHub's **default** when the file is applied through the API, not the live value: on 2026-10-20 that silently turned this on. With one maintainer and 0 approvals an extra required approval could block merges. `pnpm test:ci-config` fails if the field goes missing or turns on |
| Merge methods, required reviewers, dismissal restriction | merge, squash and rebase allowed; no required reviewers; dismissal restriction **off**, all named explicitly in the file (2026-11-11) | The same reason: left out, an import through the API would reset them to GitHub's defaults |
| Code-owner review | **off** | `.github/CODEOWNERS` still requests review automatically. A required code-owner approval cannot be given by the author, so enabling it now would block every PR |
| Bypass | **none** (founder decision 2026-10-19, security audit INF-05) | A standing bypass let one account merge past failing checks. Break-glass is now an explicit, visible ruleset edit (below) |

**When a second maintainer joins:** change `required_approving_review_count` to `1`, set `require_code_owner_review` to
`true`, and add the second person to `CODEOWNERS` for the sensitive paths. Update this table in the same PR.

**Status:** applied to `main` on 2026-10-07 by the repository owner, created by hand in the Rulesets form with the settings in
the table above (the file was used as the specification, not imported).

On 2026-10-10 the founder approved adding the missing live `image` check. Ruleset `24691287` was updated narrowly; a full before/after comparison preserved every other existing rule/condition/bypass field, and effective main protection returned all six check names. This does not claim every setting in the versioned ruleset was imported (the live rules returned no explicit deletion rule).

### Break-glass (no standing bypass)

If Actions is down or out of minutes and a merge cannot wait: as a repository admin, edit the ruleset named `main` (its id is in `gh api repos/<owner>/<repo>/rulesets`; the id once written here no longer exists) to add the bypass, merge
the one pull request, and **remove the bypass again at once**. Say so in that PR, with the reason. GitHub records ruleset edits in
the repository's audit log, so the exception is visible afterwards instead of being a standing permission.

**An unsigned image (INF-03, synthetic staging only).** If `release-image` cannot release and a synthetic staging change cannot wait, a person may
push by hand and record `verify-image.mjs --unsigned-break-glass "<reason>"` ([image-push.md](image-push.md#break-glass-a-manual-push-synthetic-staging-only)).
`check-plan.mjs` stage C then accepts the unsigned digest and prints the reason. Both scripts refuse it for production (decision D3). List each use here,
as a line with the date, the digest and the reason, and release the same commit through CI once it is back:

| Date | Digest | Reason |
|---|---|---|
| 2026-10-30 | `sha256:daa42eb04212809ef99c1d4285dae3166eb71a87ed4e4f5bcf020c681a17c65d` (commit `888979b`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. First synthetic staging image, for the demo. Not yet released through CI. |
| 2026-10-30 | `sha256:d227aa9e78c266b8fcb7e507d030ae11104892485859f9ec4e9d1f8c2eb87d93` (commit `f03b56e2`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Release of `main` with the glibc/dpkg pins (#190) and the ledger heartbeat (#195); CI's image job was green on the same commit. Replaces the image above on synthetic staging. Not yet released through CI. |
| 2026-10-31 | `sha256:d5df735309ec472c7369c9e48cd49f49f8c0840732a215691626d76d8c76b432` (commit `6c4714de`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Release of `main` with patient demographics (spec 025 PD-a, #208, migration 0064). The push run skipped by tree reuse; the pull-request run at the same tree (`73ebb777`) had a green image job. Replaces the image above on synthetic staging. Not yet released through CI. |
| 2026-10-31 | `sha256:e1ea8d63e95f65d92bc7be12ad4e99598380121ba3e52ebf89a1218ba9e3fa33` (commit `299efbb3`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Release of `main` with the expired-capability sweep (spec 026 PR A, #214, migration 0065). The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 8 high, none with a Debian bookworm fix (one new since the last release: glibc CVE-2026-84243, unfixed in every suite). Replaces the image above on synthetic staging. Not yet released through CI. |
| 2026-11-05 | `sha256:128206aa0c6fef7bdbed7349c8ebf228041498348dc204a3a029844093373d2c` (commit `767bd0b5`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Release of `main` with medication capture (writes closed), follow-ups, structured revisions, finding reviews and evaluations from a structured source (migrations 0066 to 0070) and the synthetic assessment switch (spec 032 S3, #285, #286). The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (glibc CVE-2026-84243, still unfixed in every Debian suite). Replaces the image above on synthetic staging. Not yet released through CI. |
| 2026-11-06 | `sha256:7f3ee46a91e8564e91281d7295e5437bc8ca539259b34cfd9688783a233bfa77` (commit `661512c9`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Release of `main` with a writable `/tmp` for upload staging (#289) and migration 0071 (spec 033 slice 1, #287). The push run's image job was green on the same commit (one backend test in the same run timed out; the backend is identical to `29194ae2`, green twice). ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE, unfixed, read again 2026-11-06). Replaces the image above on synthetic staging. Not yet released through CI. |
| 2026-11-08 | `sha256:5d9f72a7982716cdc17933f5c7dfb169937de0f84f99b4017dfccc659e3a7780` (commit `859e964a`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Release of `main` with the audit verified identity (#299, migration 0072), the agentic worker binding (#302, migration 0073) and the compressed-body refusal (#310). The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE, unfixed, read again 2026-11-08). Ran only as the migration task: the release stopped at its IMAGE plan (#318). Not yet released through CI. |
| 2026-11-08 | `sha256:28eb01f9866de4b7793a341bbd287c41a7e5e2be0c973c46e6dcd96865a735ae` (commit `2a66207b`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Finishes the release above with the freshness-policy fix (#318). The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE). Replaces the `661512c9` image on synthetic staging. Not yet released through CI. |
| 2026-11-08 | `sha256:99bd603c5a20409d6f6127f0a0a751432fc6b82443c769122601878530692efb` (commit `e45ea389`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Publishes the frontend with non-current results marked (#325) and Tall Man names in results (#334); no backend or worker code changed since `2a66207b`. The push run skipped the image job by tree reuse; it was green on the pull-request head with the same tree (#336). ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE). Replaces the `2a66207b` image on synthetic staging. Not yet released through CI. |
| 2026-11-08 | `sha256:525cf336f9c4278e0e159a51780ba8fff9f4eb59693054bdd3423b534bf2646a` (commit `c0cbb367`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries migration 0074 and the `knowledge-gap` and empty-findings holds (#337, #338). The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE). Replaces the `e45ea389` image on synthetic staging. Not yet released through CI. |
| 2026-11-10 | `sha256:cff8d2e38b57e63939595a00829188a7d09c47553c25acc4384900585737c6eb` (commit `6d96bb1a`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #340 to #351: report workflow, knowledge signature checks, API error logging and workspace fixes; no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE). Replaces the `c0cbb367` image on synthetic staging. Not yet released through CI. |
| 2026-11-10 | `sha256:4707f5dfe4ac1d53c6b98f69f2f3e28d484dda62d25b19e7b6851e2456796948` (commit `6a7f6744`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #352: the report matcher checks Unicode NFC at load instead of pinning one version; no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE). Replaces the `6d96bb1a` image on synthetic staging. Not yet released through CI. |
| 2026-11-10 | `sha256:fa4ffea9e239ce364acd533777167f2c957c581a2b47b4be53013af269dedf72` (commit `56f8ddb4`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #356 (two knowledge signers need two keys), #357 (Node 22.23.4) and #361 (the deployed app stops showing its own landing); no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE). Replaces the `6a7f6744` image on synthetic staging. Not yet released through CI. |
| 2026-11-12 | `sha256:9945a965f49e10780d5adb150feb0b0bcd098144905ad4476d03af9b3025a726` (commit `6ffd2c78`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #365 to #367 (follow-up availability, clinician labels, patient identification), #370 to #374 and #376; no migration. The push run skipped the image job by tree reuse; it was green on the pull-request head `2c39da67`, which has the same tree. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), and two findings new since the last scan in the same glibc package (CVE-2026-115819 medium, CVE-2026-100290 low), both unfixed in every Debian suite. Replaces the `56f8ddb4` image on synthetic staging. Not yet released through CI. |
| 2026-11-13 | `sha256:d3a7508251064d90bc8fa3c9d12a6092eb51f1d1ac5980d24baaf2cd1e81d73c` (commit `dea296c0`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #383 (host deny rules for agent sessions, not deployed), #384 to #387 (the clinical decision workspace, frontend) and #388 (identifier keys for drugs and genes in the knowledge loader); no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), and the same counts of medium (2) and low (4) findings as the `6ffd2c78` image; the OS package layer is unchanged. Replaces the `6ffd2c78` image on synthetic staging. Not yet released through CI. |
| 2026-11-14 | `sha256:805f9c5daafce9bd3980225db772d780eeba5990f52f0048d493db6853919f49` (commit `e0ef8c3f`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #389 (the record of the dea296c0 release, docs only), #390 (patient search by label on `GET /patients`, spec 040 slice A) and #391 (migration 0075, `breaking`: the three-argument `outbox_append` through `app_tenant()`). The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), and the same counts of medium (2) and low (4) findings as the `dea296c0` image; the OS package layer is unchanged. Replaces the `dea296c0` image on synthetic staging. Not yet released through CI. |
| 2026-11-17 | `sha256:a6422933a853da9c113200595785bc7a4747405f1594b78bd5eb0d83b15971f2` (commit `52322f8e`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #392 (a repository built on this one can name its own workflows), #393 (the reviewed wording of spec 038), #394 (prescribable ingredients and brand-name search, spec 029 Amendment 1), #395 to #398 (spec 041 easier daily use and one navigation, clinical type features) and #399 (the sign-in night look); no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), 3 medium and 4 low: one medium new since the `e0ef8c3f` image's scan (CVE-2026-125709 in gcc-12 `12.2.0-14+deb12u1`, the package version that image already carried); the OS package layer is unchanged. Replaces the `e0ef8c3f` image on synthetic staging. Not yet released through CI. |
| 2026-11-18 | `sha256:98fdab4963be47fd74e460ac0f9a52927cc2192b83c4be91d21ff968e08652e9` (commit `b5345466`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #401 and #403 (the records of the e0ef8c3f and 52322f8e releases, docs only) and #402 (opening another patient starts at their current record, frontend); no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), and the same counts of medium (3) and low (4) findings as the `52322f8e` image; the OS package layer is unchanged. Replaces the `52322f8e` image on synthetic staging. Not yet released through CI. |
| 2026-11-19 | `sha256:84886621b6d45f937543b2e4afec67d37515ccc6325037da6ea51ebf2e286108` (commit `f9571f06`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #404 (the record of the b5345466 release, docs only), #405, #406 and #408 to #412 (tests, CI and docs only), #407 (the signal colour, spec 043, frontend) and #414 (tooltips on icon-only controls, spec 042, frontend; adds `@radix-ui/react-tooltip`); no migration. The push run's image job was green on the same commit. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), 6 medium and 4 low: three mediums new since the `b5345466` image's scan (CVE-2026-121757, CVE-2026-121758 and CVE-2026-124024, all in glibc `2.36-9+deb12u14`, the package version that image already carried); the OS package layer is unchanged. Replaces the `b5345466` image on synthetic staging. Not yet released through CI. |
| 2026-11-21 | `sha256:93fed636a8f998bd584cefda1d3e83fee1f60fa2a23fb5dce99ff2d0b16bf632` (commit `f681000d`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #415, #418 and #420 (tests only), #413 and #417 (CI and the record of the f9571f06 release), #416 (the AWS provider 6.73.0, lock file only) and #419 (Node 22.23.5 in the image, the 2026-11-11 security release); no migration. The push run skipped the image job by tree reuse; the pull-request run on the same tree (head `3256b4f3`) had it green. ECR's scan of the linux/amd64 image: 0 critical, 1 high (the same glibc CVE), 6 medium and 5 low: one low new since the `f9571f06` image's scan (CVE-2026-126765 in glibc `2.36-9+deb12u14`, the package version that image already carried). **Never ran:** the release check refused its MIGRATE plan over the S3 gateway endpoint's address ranges (fixed in #423), and the release went out from `5fe8fdbd` instead. |
| 2026-11-21 | `sha256:f561975b26f06c7ee6dab59d79eba50cf45c4250373fac6a874a0b331ab6018b` (commit `5fe8fdbd`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries everything in the `f681000d` row above, plus #421 (a CI action version), #422 (a browser test) and #423 (the release check accepts the S3 gateway endpoint reading its AWS-managed address ranges); no migration. The push run skipped the image job by tree reuse; the pull-request run on the same tree (head `0e793820`) had it green. ECR's scan of the linux/amd64 image: the same 12 findings as the `f681000d` image (0 critical, 1 high, 6 medium, 5 low); the OS package layer is the same as that image's. Replaces the `f9571f06` image on synthetic staging. Not yet released through CI. |
| 2026-11-25 | `sha256:ed80eaa88982a221fbbebd58bd044d721bafb39a61e8393cf455f9633db28ff9` (commit `78bc3f94`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #424 to #481: migrations 0076 (#437, follow-up closure acknowledgements) and 0077 (#451, the patient access review), the phenoconversion notices (spec 045), the release clinical-review gate (#455), the knowledge signers' Terraform and release modes (#436, #438, #458) and the chat's retirement (spec 052, #479, #481). The push run skipped the image job by tree reuse; the pull-request run on the same tree (head `4088e149`) had it green. ECR's scan of the linux/amd64 image: 0 critical, 1 high, 5 medium, 4 low; the high is the same glibc CVE-2026-84243, unfixed in every Debian suite (read again 2026-11-25), and needs a message locale other than C, which this image does not run. Its 22 clinical files went out under the staging exception (spec 048, [clinical-reviews](clinical-reviews/78bc3f9478581080ae2c22c844e3ff6493b316ec.json)). Replaces the `5fe8fdbd` image on synthetic staging. Not yet released through CI. |
| 2026-12-03 | `sha256:1500807100fba39b857d6c2f2de0773955e2640d1875ee15e4ff57396aa190ae` (commit `f1bb7020`) | CI cannot sign: this account's organization SCP denies GitHub OIDC providers. Carries #482 to #559: migrations 0078 (#526, Help's model usage), 0079 (#524, the Zone K knowledge projection) and 0080 (#541, PGx lab orders and structured result manifests), Help's lane, route and Bedrock adapter with the model switch off (spec 053, #501 to #556), the what-if and drug-class views (specs 056 and 057) and the FHIR and HL7 PGx adapters (#535). The break-glass record was written 2026-12-03 00:46 UTC. ECR's scan of the linux/amd64 image (manifest `sha256:c26a56ce6c73…`, 2026-12-03 00:46 UTC): 0 critical, 1 high, 5 medium, 4 low; the high is the same glibc CVE-2026-84243 as on the `78bc3f94` image (unfixed in every Debian suite when last read, 2026-11-25), which needs a message locale other than C, which this image does not run. Its 21 clinical files went out under the staging exception (spec 048, [clinical-reviews](clinical-reviews/f1bb7020e302dfd6d1e1dc17f0a6bd408e980432.json)). Replaces the `78bc3f94` image on synthetic staging. Not yet released through CI. |

An image pushed and signed by a person through the release role on synthetic staging (decision D6, [image-push.md](image-push.md#synthetic-staging-without-github-oidc-a-person-runs-the-release-step-d6))
is not break-glass and gets no row here: it is CI's scanned archive and its record says `signature`.

### Turning it on

1. Merge the PR that adds these files, and let CI run on `main` once. A check name can only be required after it has reported.
2. GitHub → repository **Settings → Rules → Rulesets → New ruleset → Import a ruleset**, and choose `.github/rulesets/main.json`.
3. Review the page it shows (target: default branch; the six checks; bypass: Admin, pull request only) and **Create**.
4. Check it: open a throwaway PR and confirm it cannot merge until all six checks are green, and that
   `git push --force origin main` is refused.
5. Settings → Actions → General: confirm Actions is allowed, and that **Workflow permissions** is "Read repository contents".
   (The workflow also states its own permissions, so a permissive default would not widen it.)

Renaming a job in `ci.yml` silently stops requiring it, which is why `pnpm test:ci-config` fails if the job names and the
ruleset's required checks disagree.

### A check that cannot go red

`.github/ci/can-go-red.test.mjs` (part of `pnpm test:ci-config`) fails when `continue-on-error` is set, when a test script that skips without
a database runs only in jobs that have none, when no workflow reaches a package `test*` script, or when a CI test names a path that does not
exist. An exception goes in the list at the top of that file with its reason; an entry that stops matching fails too.

## Other automation

- **Dependabot** (`.github/dependabot.yml`): weekly; npm, GitHub Actions and Terraform minor/patch updates are grouped,
  major updates arrive one at a time; also the CI emulator pin, the local compose file and the API image's base layers
  (`docker`, for `infrastructure/docker`). Major updates of `@nestjs/*` and every update of the `node` base image are ignored: Nest
  packages must move together and Node is pinned to an exact release in many files, so each is a planned migration PR (a lone
  bump fails typecheck or the Dockerfile guard). Every update of `@aws-sdk/client-bedrock-runtime` is ignored too: its version is
  exact and written into every receipt (spec 053 C4a), so the pin moves in its own planned PR, with the adapter's constant.
- **Weekly rescan** (`.github/workflows/rescan.yml`, founder decision 2026-10-20: weekly, advisory): every Monday it builds the
  API image fresh and fails on a fixed CRITICAL or HIGH finding (the same gate as the `image` job), and fails on a high or
  critical advisory in the production dependencies (`pnpm audit --prod`). It also prints, without failing, the findings in the
  CI PostgreSQL service image (test-only, never deployed; it carried 25 fixed HIGH/CRITICAL findings on 2026-10-20). It never
  runs on push or pull request, so it cannot block a merge. A failed scheduled run makes GitHub email whoever last edited the
  schedule; run it by hand from the Actions tab (`workflow_dispatch`).
- **Nightly browser suite on PostgreSQL** (`.github/workflows/e2e-storage.yml`, founder decision 2026-10-31: nightly, advisory, alert by GitHub's
  email like the rescan): the `e2e:storage` Playwright suite, which until then ran only by hand, against a PostgreSQL 16 service container with
  row-level security, a non-owner application login, all migrations and the seven synthetic personas' memberships. `scripts/e2e-storage/provision.sh`
  builds that database from an empty server (it is the "Memberships" procedure of [local-storage-browser.md](local-storage-browser.md) as one script,
  and refuses a second run, a non-loopback host, a login that is `postgres` and a membership count other than seven in two organizations). It runs at
  08:53 UTC (04:53 in Puerto Rico), after the 07:41 nightly of `ci.yml`, on schedule and by hand only, so it never gates a merge and costs a pull
  request nothing; it needs no secret and has `contents: read`. A failed **scheduled** run makes GitHub email whoever last edited the schedule; a manual run
  shows its result in the Actions tab and emails nobody. What it proves: the signed-in pages work against the real database and policies on `main`.
  What it does not: the production image, AWS storage or any deployed service, and it runs `main` only, never a pull request. `supply-chain.test.mjs` pins
  that it stays advisory, time-limited, one run at a time and without write permission. Its cost is a knob: the cron line.
  Since 2026-12-19 it also runs the patient-decisions suite (`pnpm --filter @telesphoros/backend test:decision-browser`: recording a decision and its
  follow-up), which no workflow ran before. It makes its own database, so it runs even when `e2e:storage` fails.
- **CODEOWNERS** (`.github/CODEOWNERS`): requests review for migrations, auth and tenancy, clinical content and logic,
  infrastructure, and CI itself.
- **Pull request template** (`.github/pull_request_template.md`): carries the safety invariants onto every PR
  (synthetic data only, no PHI or secrets, BAA status, clinical hold).

## Running the same checks locally

```bash
pnpm install --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm test:infra && pnpm test:ci-config && pnpm check:workflows
# The database and S3 tiers: docs/database.md. The browser tests: pnpm --filter @telesphoros/frontend e2e
```

CI does not run the 5 backend spec files that test the private report-reader engine itself: every hosted run skips them (`[jest] ENGINE ABSENT`).
Where they run, how to run them, and their last result: `docs/lab-report-reader.md`, "Where the 5 run".


## API image and rehearsal (FD-4b)

The `image` job is required in the versioned ruleset and, after the approved 2026-10-10 setting update, effective main protection. It builds linux/amd64 without publishing, exports an OCI archive with SBOM and provenance, blocks fixed HIGH/CRITICAL vulnerabilities with an empty reviewed exception list, and runs the synthetic TLS/provisioning/migration/two-task containment rehearsal. See [the image runbook](../../infrastructure/docker/README.md). The Docker load exporter is used for execution; the private, one-day OCI artifact retains attestations. No keyless signing, deploy identity or cloud access is introduced.

The database job also retains seven-day aggregate-only F1 catalogue, F2 independent-byte and F3 application-recovery artifacts. Separate validators require F2/F3 records from all three profiles at the tested checkout. F2 keeps application recovery false; F3 separately exercises actual synthetic application paths while clinical approval and native replication stay false. See [F2](independent-recovery.md) and [F3](application-recovery.md).

The pristine-database check expects production startup refusal before HTTP listen, reflecting the existing ledger bootstrap guard. It does not weaken that guard to force a pre-migration HTTP 503. After migrations, both tasks must pass health/readiness and reject unauthenticated access; the independent compiled writer process must refuse contained-tenant writes while a healthy-tenant control succeeds. This does not verify live Cognito, S3, IAM, RDS or Fargate.
