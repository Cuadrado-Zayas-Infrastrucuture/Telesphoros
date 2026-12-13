# Releasing onto running synthetic staging

**Status: the scripts and their tests exist for every step (spec 027, PR 3a and PR 3b); no release has run the verification, frontend and
state-backup scripts yet.** Synthetic data only. Spec:
[specs/027-staging-freshness](../../specs/027-staging-freshness/). What is applied now: [environments.md](environments.md).

Releases before this one ran from copies of scripts in `~/telesphoros-private/release-<commit>/`, each edited for its release. Two things went
stale that way: the var file (one folder still named the first image) and the release check, which was widened each time to expect other
people's merged Terraform. The steps in `scripts/staging/release/` replace those copies. They are now subcommands of one entry point, `release.sh` (audit L5 consolidation, 2026-12-09): `release.sh claim`, `plan`, `apply`, `image`, `migrate`, `prune-snapshots`, `verify`, `frontend` and `state-backup`, with the shared helpers still in `lib.sh`. Their live values come from the private
`~/telesphoros-private/staging/stack.env` (see the header of `lib.sh`); a release's outputs go to `~/telesphoros-private/releases/<commit>/`.

## What is fixed now

| Then | Now |
| --- | --- |
| Each release used the var file of the release before it, found by reading folders | **One var file:** `~/telesphoros-private/staging/current.tfvars` and its `.sha256`. A plan refuses it if it was edited by hand, or if the image it names is not what ECS runs. After an IMAGE apply exits 0, that release's var file becomes the current one |
| The release check was edited to accept that release's other changes | **Fixed shapes** (`release-check.mjs`): MIGRATE changes the migration task definition only, IMAGE the task definitions and the two services only. Anything else is refused: merged Terraform goes out first as its own **INFRA** plan |
| Any session could plan, and a saved plan could be applied after another apply | **A claim** (`release.sh claim`): one owner plans and applies at a time. **A record next to each plan**: the state serial and lineage, the clone HEAD, the var file's and the plan's sha256. `release.sh apply` refuses a plan whose record does not match the stack now, and Terraform refuses it too ("Saved plan is stale", rehearsed in `release-rehearsal.test.mjs`) |
| The apply script was edited to pin the plan's hash | `release.sh apply` takes the hash as an argument, typed after reading the plan |
| The image and migration scripts were copied and re-pinned each release: the commit, the paths, the reason for an unsigned image, and the exact pending migrations | **`release.sh image` and `release.sh migrate`** take the commit. The reason is a file you write per release. The pending migrations must be exactly those at the commit after `newestMigration` in `staging-expected.json` on `origin/main` (`migration-pending.mjs`); only a rerun after an interrupted `migrate-up` may find fewer |
| The verification, frontend and state-backup scripts were copied too, with the hosts, the alarm count and a backup serial written in | **`release.sh verify`, `release.sh frontend` and `release.sh state-backup`** read what to expect from `current.tfvars`, the hosts from `stack.env` (`API_BASE_URL`, `APP_URL`) and the serial from the IMAGE plan's record (the INFRA plan's, after an INFRA apply alone). The frontend is built with the assessment exactly when `current.tfvars` switches it on, and published only after a verification newer than the last apply |
| A Lambda went out as whatever `dist` the clone last built: Terraform zips the folder as it finds it | **Every plan builds each Lambda** in the clone first (`build_lambdas` in `lib.sh`): a frozen install, an emptied `dist`, umask 022 so the function can read each file, and the zips recorded next to the plan (`PLAN.bundles`); `release.sh apply` refuses a zip that changed since. The first plan after this may show the password-change notifier's function changing once, if the deployed zip was built from other source or with other file modes: that change goes out in an INFRA plan, read like any other |
| A switch that is a Terraform variable could only go in by editing the canonical var file by hand | **One-flag modes**, same image, one reviewed variable, the API task definition and its service only: `FENCE-CLOSE` / `FENCE-OPEN` for medication recording ([medication-fence-transitions.md](medication-fence-transitions.md)), `ASSESSMENT-ON` / `ASSESSMENT-OFF` for the synthetic assessment ([synthetic-assessment-switch.md](synthetic-assessment-switch.md)), `SIGNER-KEYS-ON` / `SIGNER-KEYS-OFF` for the knowledge signers' public keys on the API ([knowledge-signing.md](knowledge-signing.md)), and `HELP-ON` / `HELP-OFF` for Help's model, which alone also creates or deletes one IAM policy and its attachment to the API task role, each checked by content ([help-model-switch.md](help-model-switch.md)) |

## The steps

1. `scripts/staging/staging-status.sh` (spec 027, PR 2): read its table. Anything merged and not applied goes out first, as step 3 with INFRA.
2. `scripts/staging/release/release.sh claim take NAME "reason"`. Every later step runs with `CLAIM_OWNER=NAME`. If `take` refuses,
   `release.sh claim show` names the holder: ask them, and never plan from another session's pin or saved plan.
3. INFRA, only if step 1 listed merged Terraform: `release.sh plan INFRA COMMIT`, read the plan text line by line, then `release.sh apply INFRA COMMIT SHA256`.
   A plan whose only change is an output prints `Changes to Outputs:` and no `Plan:` line: INFRA accepts it, and it goes out first, because MIGRATE and IMAGE refuse any output change.
   When the release stops there (an INFRA apply alone), back the state up with `release.sh state-backup BACKUP COMMIT INFRA`, then the Drive copy.
4. The image, unsigned under break-glass ([image-push.md](image-push.md)): write the reason, one line, to
   `~/telesphoros-private/releases/COMMIT/break-glass-reason.txt`, then `release.sh image BUILD COMMIT`. It needs CI's image job green on COMMIT,
   builds and rehearses in `<clone>-release-<commit8>`, waits for ECR's scan, and writes `verified-image.json`, then `new_image.txt` last.
   Before it builds anything, the clinical review gate (spec 048, `clinical-review.mjs`) compares COMMIT with the commit of the image that
   runs (`image.commit` in `staging-expected.json`, whose digest must be the one ECS runs). With no change under the clinical paths it
   writes `clinical-review.json` itself and goes on. Otherwise it stops and lists the changed files, until `releases/COMMIT/clinical-review.json` holds either:
   - **Kevin's review:** he writes the bytes with `node scripts/staging/release/clinical-review.mjs message BASE COMMIT > review.msg`, signs
     them with `aws kms sign --key-id alias/telesphoros-staging-knowledge-signer-kevin --message fileb://review.msg --message-type RAW
     --signing-algorithm ECDSA_SHA_256 --query Signature --output text`, and the record is
     `clinical-review.mjs record CLONE BASE COMMIT SIGNATURE > clinical-review.json`. **Once his ML-DSA key exists**
     (`alias/telesphoros-staging-knowledge-signer-kevin-ml-dsa`), the gate refuses that format-1 record and wants format 2 instead
     ([post-quantum plan](../design/plans/post-quantum-readiness.md), slice B): `clinical-review.mjs message-v2 CLONE BASE COMMIT > review.msg`
     (it adds a SHA-256 manifest of every file of COMMIT), the same `aws kms sign` with the P-256 key, a second one with
     `--key-id alias/telesphoros-staging-knowledge-signer-kevin-ml-dsa --signing-algorithm ML_DSA_SHAKE_256` on the same `review.msg`, then
     `clinical-review.mjs record-v2 CLONE BASE COMMIT ECDSA_SIGNATURE ML_DSA_SIGNATURE > clinical-review.json`. The gate checks the
     ECDSA signature itself and asks KMS `Verify` about the ML-DSA one; both must pass; or
   - **the founder's exception, staging only:** `clinical-review.mjs exception CLONE BASE COMMIT "one line, 10 to 300 characters"`. The gate
     prints `EXCEPTION`, and the record says so in git (step 7). Until Kevin's KMS key exists (`knowledge_signers`), this is the only way a
     release with a clinical change goes out.
5. `release.sh plan MIGRATE COMMIT`, read it, `release.sh apply MIGRATE COMMIT SHA256`. Then `release.sh plan IMAGE COMMIT` and read it **before migrating**: it needs
   only the MIGRATE apply, and `release.sh migrate` refuses to start without this release's IMAGE plan, recorded (so it passed the release check) and
   still matching the stack. Then `release.sh migrate MIGRATE COMMIT`, only while nobody uses staging: it checks the pending migrations, the idle
   window and takes an RDS snapshot before `migrate-up`, and writes `migrate-status.txt` saying `pending: (none)`. Last, it keeps the newest 3
   pre-migration snapshots and deletes older ones (`release.sh prune-snapshots`; a failure there is a warning, not a stopped release; run it alone
   without `--yes` to see what it would delete). With nothing to migrate it records that and takes no snapshot. **From `migrate-up` until the IMAGE apply, staging is down**: the running API answers 503 on
   `/api/v1/ready` to a schema it does not know, and that is the load balancer's health check (two hours on 2026-11-08, when the IMAGE plan
   was refused after migrating).
6. `release.sh apply IMAGE COMMIT SHA256` with the IMAGE plan you read, right after `release.sh migrate`. When its log ends `== apply exit status: 0`, `current.tfvars` is this release's.
   Then `release.sh verify IMAGE COMMIT` (read-only). A hold right after the apply means old tasks are still stopping: run it again in five minutes.
6a. Only when this release turns the synthetic assessment on: `release.sh plan ASSESSMENT-ON COMMIT OPERATION_ID`, read it, `release.sh apply ASSESSMENT-ON COMMIT SHA256 OPERATION_ID`
   ([synthetic-assessment-switch.md](synthetic-assessment-switch.md)). It refuses to plan until this release's IMAGE apply finished, migrations are complete and
   the running image has a verification record: a signature, or a break-glass record with a written reason. `ASSESSMENT-OFF` takes it away again and waits for nothing.
   After each such apply, `release.sh verify ASSESSMENT-ON|ASSESSMENT-OFF COMMIT OPERATION_ID`.
   The knowledge signers' public keys go the same way, once an INFRA plan has created the keys: `release.sh plan SIGNER-KEYS-ON COMMIT OPERATION_ID`, read it,
   `release.sh apply SIGNER-KEYS-ON COMMIT SHA256 OPERATION_ID`, then `release.sh verify SIGNER-KEYS-ON COMMIT OPERATION_ID`, which compares each key on the API task with
   the one KMS holds ([knowledge-signing.md](knowledge-signing.md), step 4). The same gate as `ASSESSMENT-ON`; `SIGNER-KEYS-OFF` waits for nothing.
   Help's model goes the same way (spec 053 C4d): `release.sh plan HELP-ON COMMIT OPERATION_ID`, read it, `release.sh apply HELP-ON COMMIT SHA256 OPERATION_ID`, then
   `release.sh verify HELP-ON COMMIT OPERATION_ID`, which checks Help's seven settings on the API task and Help's policy on the API task role
   ([help-model-switch.md](help-model-switch.md)). The same gate as `ASSESSMENT-ON`; `HELP-OFF` waits for nothing.
6b. `release.sh frontend DRY COMMIT`, read `publish-dry.txt`, then `release.sh frontend PUBLISH COMMIT`. Both refuse until a verification newer than the last apply passed.
6c. `release.sh state-backup BACKUP COMMIT` (three passphrase prompts), then the Drive copy and its round trip.
7. `staging-status.sh` again, then update `docs/ops/staging-expected.json` and [environments.md](environments.md) in one pull request.
   Its `newestMigration` is what the next release's `release.sh migrate` counts from: until that pull request merges, the next migration step refuses.
   The same pull request copies `releases/COMMIT/clinical-review.json` to `docs/ops/clinical-reviews/COMMIT.json`, so every release's
   review, exception or "no clinical change" is in git.
8. `release.sh claim release NAME`.

Every plan is read as text before its apply. The checks refuse shapes; they do not approve a plan.
