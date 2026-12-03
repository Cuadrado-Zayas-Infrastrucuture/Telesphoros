# Environments: what is applied, and where

This page is the one place that says what exists outside a developer's machine. Read it before any page that says "never applied" or "nothing
is deployed". Dated records (`docs/status/`, `docs/verification/`, `docs/design/plans/`, `CHANGELOG.md`, the dated sections of
[STATUS.md](../STATUS.md)) keep the wording of their own date and are not rewritten.

**Last checked against AWS: 2026-11-08**, read-only, by the commands at the end of this page. A pull request that changes what is applied
updates this page in the same pull request.

| Environment | Exists | Data | Where |
| --- | --- | --- | --- |
| Local | On a developer's machine | Synthetic fixtures | "Running things locally" in [STATUS.md](../STATUS.md); [local-storage-operations.md](local-storage-operations.md) |
| Staging (synthetic) | **Yes**, since 2026-10-30 | Synthetic only. The AWS BAA is not executed, so no real patient data may enter it | AWS `us-east-2`; `app.staging.telesphoros.app` |
| Production | **No** | None | Nothing applied. The first-apply gates are in `infrastructure/terraform/README.md` and [deployment.md](deployment.md) |

## Staging (synthetic)

Applied by hand from the founder's backend clone, as the staged plans in [staging-plan-review.md](staging-plan-review.md) (stage A on
2026-10-29; stages B and C and the SES sender change by 2026-10-30). Later releases onto the running stack: `main` `f03b56e2` on 2026-10-30
(glibc/dpkg pins, the ledger heartbeat #195, the patient-identity KMS policy #198, migrations 0061 to 0063), and on 2026-10-31 the
CloudFront `/assets/*` cache (#202, #212), then `main` `6c4714de` (patient demographics, spec 025 PD-a, migration 0064; the same apply removed
the issuer's three log alarms, #210), then `main` `299efbb3` the same evening (spec 026: the worker removes expired capabilities every minute,
#214, migration 0065) and #216's three sweep alarms. On 2026-11-05 `main` `767bd0b5`: medication recording closed first (`FENCE-CLOSE`),
migrations 0066 to 0070, then the synthetic assessment switched on (`ASSESSMENT-ON`, spec 032 S3); that night an `INFRA` apply from `d5a1a7fb`
gave the intake its multipart listing (#288). On 2026-11-06 `main` `661512c9`: the image with a writable `/tmp` for upload staging (#289),
migration 0071 (spec 033 slice 1), the frontend with unfinished uploads (#290) and the new sidebar (#291), then one rehearsal of the
assessment kill switch (`ASSESSMENT-OFF` and back on). On 2026-11-07 an `INFRA` apply from `main` `01325995` added the daily freshness check
(spec 027 PR 4, #304; the plan built both Lambdas first, #303): no image, task definition or migration changed. That evening a second
`INFRA` apply from `main` `e6050644` changed only the freshness Lambda's code, so a failed publish reports the error's class only (#313); it
was the first plan with the AWS provider at 6.72.0 (#295), whose read-back the release check accepts since #314. On 2026-11-08 the release
of `main` `859e964a` stopped halfway: its MIGRATE step applied migrations 0072 and 0073 (#299, #302), then its IMAGE plan was refused,
because the freshness policy named the two services by resource and so was read only at apply (#318). The old `661512c9` API refused
readiness on the new schema, so the load balancer kept replacing its task: the staging API was down from about 00:16 to 02:29 UTC. The
release resumed from `main` `2a66207b` (#318, #319): its MIGRATE step found nothing pending, its IMAGE apply put the API on task
definition revision 12 and the worker on 7, both on the new image, and the frontend build was unchanged, so it was not republished. Later that
day an `INFRA` apply from `main` `d4ea5572` changed only the freshness Lambda's code, so its daily check counts only the files an apply
reads (#333). The same day the release of `main` `e45ea389` put the API on task definition revision 13 and the worker on 8, with no
migration pending and no backend or worker code changed since `2a66207b`, and published the frontend with non-current results marked (#325)
and Tall Man names in results (#334). That afternoon the release of `main` `c0cbb367` applied migration 0074 (#337) and put the API on task
definition revision 14 and the worker on 9, with a combination that has no guideline cell held as `knowledge-gap` (#337) and a report with
no findings held (#338); the migration is not `expand`, so the old API refused readiness and the API was down from 17:12 to 17:16 UTC until
the new image took over. On 2026-11-10 the release of `main` `6d96bb1a` put the API on task definition revision 15 and the worker on 10, with no
migration pending, and published the frontend (#340 to #350: report workflow retries, knowledge signature checks, API error logging, report list
roles, workspace upload fixes and patient read queries); an `INFRA` apply from the same commit first recorded the output #348 added, and changed no
resource (#351). Later on 2026-11-10 the release of `main` `6a7f6744` put the API on task definition revision 16 and the worker on 11, with no
migration pending and the frontend unchanged (#352: the report matcher checks Unicode NFC at load). That evening the release of `main` `56f8ddb4` put the API on revision 17 and
the worker on 12 (Node 22.23.4, #357; two knowledge signers need two keys, #356) and published the frontend: signed out, the app's
home page now goes to its own sign-in page (#361). On 2026-11-12 the release of `main` `6ffd2c78` first applied, as `INFRA`, recovery notices on
the 36 existing alarms (#377) and eight new ones (#379); the AWS free plan refused #368's 7 days of database backups, so staging keeps 1 (#381).
It then put the API on revision 18 and the worker on 13, with no migration pending, and published the frontend (#365 to #367: follow-up
availability, clinician labels, patient identification; #370 to #374 and #376). On 2026-11-13 the release of `main` `dea296c0`, with no
Terraform change to apply first, put the API on revision 19 and the worker on 14, with no migration pending, and published the frontend
(#384 to #387: the clinical decision workspace; #388: identifier keys for drugs and genes in the knowledge loader). On 2026-11-14 the release of `main` `e0ef8c3f`,
again with no Terraform change to apply first, migrated the database to 0075 (#391: the three-argument `outbox_append` through `app_tenant()`), put the API
on revision 20 and the worker on 15, and published the frontend (#390: patient search by label). On 2026-11-17 the release of `main` `52322f8e`, with no
Terraform change to apply first and no migration pending, put the API on revision 21 and the worker on 16 and published the frontend (#393 to #399: the
reviewed workspace wording, prescribable drugs and brand-name search, easier daily use, one navigation, clinical type features and the sign-in night look).
On 2026-11-18 the release of `main` `b5345466`, again with no Terraform change to apply first and no migration pending, put the API on revision 22 and the
worker on 17 and published the frontend (#402: opening another patient starts at their current record). On 2026-11-19 the release of `main` `f9571f06`,
again with no Terraform change to apply first and no migration pending, put the API on revision 23 and the worker on 18 and published the frontend (#407:
the landing's signal colour as decoration and progress, spec 043; #414: icon-only controls name themselves in a tooltip, spec 042). On 2026-11-21 the
release of `main` `5fe8fdbd`, with no migration pending, put the API on revision 24 and the worker on 19 (#419: the image runs Node 22.23.5) and published
the frontend unchanged. Its one Terraform input, #416 (the AWS provider 6.73.0, lock file only), went out with that release's plans and changed no
resource. On 2026-11-25 the release of `main` `78bc3f94` (#481, the newest commit whose image job ran green; #482 to #484 after it change the
frontend, docs and tests only) migrated through 0077 (#437: follow-up closure acknowledgements, 0076; #451: the patient access review, 0077) and
put the API on revision 25 and the worker on 20. Its 22 clinical files since `5fe8fdbd` went out under the staging exception, without Kevin's signed
review ([clinical-reviews](clinical-reviews/78bc3f9478581080ae2c22c844e3ff6493b316ec.json), spec 048). Its Terraform inputs, #436, #438 and #458 (the
knowledge signers), went out with that release's plans and changed no resource. Its frontend waited for the freshness check, which could not finish on
2026-11-25 because `main` was 347 files past `5fe8fdbd` (its compare stopped at 300); once #495 named `78bc3f94` here, the check completed and the
frontend was published on 2026-11-26. Later on 2026-11-26 an `INFRA` apply of `main` `aa06f9a0` (#500: the freshness check diffs both commits' file
trees instead of reading GitHub's compare) changed one resource, the freshness Lambda; a run by hand right after it completed with no refused read.
Earlier on 2026-11-23 an `INFRA` apply of `main` `13297882` had created the `jan` and `kevin` knowledge-signer IAM users and MFA-gated signing roles
(`knowledge-signer-people.tf`). On 2026-11-30 an `INFRA` apply of `main` `741d23ef` (bringing in Dependabot #512, AWS provider 6.74.0, lock file
only) added the two asymmetric `ECC_NIST_P256` KMS knowledge-signing keys and aliases for `jan` and `kevin` (`knowledge-signing.tf`,
`knowledge_signer_keys_on_api` still off, so the API and worker task definitions and services did not change).
On 2026-12-03 the release of `main` `f1bb7020` (#559, the newest commit whose image job ran green; #568 to #570 after it change no image input, so
CI skipped their image job and the Usage charts of #568 wait for the next release) migrated through 0080 (#526: Help's model usage, 0078; #524: the
Zone K projection, 0079; #541: PGx lab orders and manifests, 0080) and put the API on revision 26 and the worker on 21. Staging was down from
`migrate-up` at 00:58 UTC until the new tasks were healthy, about fifteen minutes. Its 21 clinical files since `78bc3f94` went out under the staging
exception, without Kevin's signed review ([clinical-reviews](clinical-reviews/f1bb7020e302dfd6d1e1dc17f0a6bd408e980432.json), spec 048). It had no
Terraform input to apply. No CI job holds cloud credentials or applies anything.
`knowledge_signer_keys_on_api` still off, so the API and worker task definitions and services did not change). On 2026-12-03 the release of
`main` `f1bb7020` (#559) migrated through 0080 (#526: Help's model usage, 0078; #524: the Zone K knowledge projection, 0079; #541: PGx lab orders
and structured result manifests, 0080) and put the API on revision 26 and the worker on 21. Staging answered `ready` 503 between the migration and
the `IMAGE` apply, as the runbook says it will, and 200 after. Its 21 clinical files since `78bc3f94` went out under the staging exception, without
Kevin's signed review ([clinical-reviews](clinical-reviews/f1bb7020e302dfd6d1e1dc17f0a6bd408e980432.json), spec 048). No Terraform input had
merged since `741d23ef`, so its plans changed only the migration task and the services' image. Its frontend was published the same day.
No CI job holds cloud credentials or applies anything.

The last apply read the backend clone at, and so applied from `main` `f1bb7020` (the 2026-12-03 `IMAGE` apply): anything merged after it that an apply reads (`infrastructure/terraform/` and `infrastructure/lambda/`, less tests,
docs and examples: [terraform-inputs.json](../../scripts/staging/terraform-inputs.json)) is not applied until a release says so here. The values in the table below are kept as data in
[staging-expected.json](staging-expected.json) (spec 027); a guard in `pnpm test:ci-config` fails when this page and that file disagree, so change
both in the same pull request.

| Piece | What runs (read 2026-11-08) | What production adds or changes |
| --- | --- | --- |
| API | ECS Fargate service `telesphoros-staging-api` on cluster `telesphoros-staging-api`: 1 task, task definition revision 26, image `sha256:1500807100fb…` (commit `f1bb7020`, pushed by hand; see "Break-glass" in [ci-cd.md](ci-cd.md)), `NODE_ENV=production`. Patient name and date of birth are encrypted under a KMS data key per patient; the task's key policy only allows calls with a `{tenant, patient}` encryption context. `MEDICATION_WRITES=disabled` (medication recording answers with a fixed pause message) and `SYNTHETIC_ASSESSMENT=enabled` (next row) | At least 2 tasks; only images signed in CI |
| Worker | Service `telesphoros-staging-worker`, 1 task (task definition revision 21), the same image. It runs the upload sweep and stale-file checks, and since 2026-10-31 removes expired tenant capabilities every minute (its first run removed the 73 that had accumulated; [jobs.md](jobs.md)) | |
| Issuer | **No service runs.** Its roles exist; its log alarms were removed on 2026-10-31 (#210), since only the issuer's own logs could raise them. Tenant binding is still `dual` (the database accepts the tenant the API sets) | The issuer service, and capability-only binding before real data |
| Synthetic assessment | **On** since 2026-11-05 (spec 032 S3): the API evaluates a reviewed structured report against the synthetic knowledge baked into the image (`/app/synthetic-knowledge`) and the frontend is built with the assessment controls. `ASSESSMENT-OFF` is the kill switch: the routes answer 503 again and stored evaluations stay stored (rehearsed off and on 2026-11-06). The two-person check SC-001 has not been run on staging yet | None: `synthetic_assessment_enabled` is accepted only by the synthetic profile |
| Lab-report pipeline and queued evaluation | **Off.** `NODE_ENV=production` refuses `LAB_REPORT_PIPELINE` and `EVALUATION_REQUESTS` (`apps/backend/src/config/env.ts`), so those routes answer 503 | |
| Frontend | S3 and CloudFront for `app.staging`, `www.staging` and `staging.telesphoros.app`. `index.html` was last published 2026-12-03 01:16 UTC from commit `f1bb7020`, built with the synthetic assessment controls ([frontend-publish.md](frontend-publish.md)). The hashed build output (`/assets/*`) is cached and compressed at the edge (managed CachingOptimized policy). The production build accepts structured JSON reports only | |
| Frontend | S3 and CloudFront for `app.staging`, `www.staging` and `staging.telesphoros.app`. `index.html` was last published 2026-12-03 from commit `f1bb7020` (live entry `assets/index-Dwge2oQw.js`), built with the synthetic assessment controls ([frontend-publish.md](frontend-publish.md)). The hashed build output (`/assets/*`) is cached and compressed at the edge (managed CachingOptimized policy). The production build accepts structured JSON reports only | |
| Database | RDS PostgreSQL 16.13, `db.t4g.micro`, one Availability Zone, automated backups kept 1 day. Migrated through 0080; manual snapshots `telesphoros-staging-pre-e0ef8c3f`, `telesphoros-staging-pre-78bc3f94` and `telesphoros-staging-pre-f1bb7020` were taken before 0075, 0076 and 0078 (each release keeps the newest three, as `migrate.sh` does; the 2026-12-03 release deleted `telesphoros-staging-pre-c0cbb367`) | Multi-AZ, deletion protection, at least 7 days of backups, a copy in a second Region (`database.tf` preconditions) |
| Sign-in | Cognito user pool `telesphoros-staging` (invite only, authenticator-app MFA required); mail through SES | |
| Report files | Versioned S3 bucket with Object Lock in **GOVERNANCE** mode, 1-day default retention, no replication | Object Lock stays **GOVERNANCE**, for at least six years (`reports_lock_days` ≥ 2190, founder decision 2026-10-19, `storage.tf`); only the audit bucket must be COMPLIANCE (`profile.tf` precondition) |
| Audit trail | CloudTrail `telesphoros-staging-audit`, logging, **single Region**. It records every object read and write in the reports bucket, and deletes and lock changes in the audit bucket. The audit bucket has Object Lock in GOVERNANCE mode with 1-day retention ([audit-trail.md](audit-trail.md)) | A multi-Region trail and COMPLIANCE lock |
| Alarms | 44 CloudWatch alarms into SNS topic `telesphoros-staging-audit-alarms`, which has **1 confirmed email subscription**. Includes `ledger-compromised` ([ledger-watch.md](ledger-watch.md)), the audit alarms, the database alarms, the worker alarms and, since 2026-11-07, the freshness check's two (`freshness-check-missed`, `freshness-check-failing`; next row). Since 2026-11-12 every alarm also emails when it returns to OK (#377), and eight more watch database CPU credits, memory and read latency, API and worker CPU and memory, and the password notifier's errors (#379). The three capability-sweep alarms (failing, stale, behind; #216) were applied on 2026-10-31 once the sweep ran, and each was fired once on purpose that evening: CloudWatch ran every notification and all three returned to OK. No other alarm has been fired on purpose yet | Paging to an on-call person |
| Freshness check | Lambda `telesphoros-staging-staging-freshness`, daily at 12:00 UTC, read-only except for one message: it compares this table's facts with ECS, CloudWatch, CloudFront, the API's readiness and GitHub, and emails the alarm topic when anything differs or a read fails ([staging-freshness.md](staging-freshness.md)). Invoked once by hand on 2026-11-07, before this page's update: complete, 2 findings, no refused read. Later that day each kind of email was caused once on purpose and arrived (spec 027 T017): a finding (one extra alarm), an incomplete run (a denied read), and the `freshness-check-failing` alarm (a denied publish); each was put back and `staging-status` stayed clean ([staging-freshness.md](staging-freshness.md), "Rehearsing it") | |
| Terraform state | Versioned S3 state bucket in `us-east-2` ([terraform-state.md](terraform-state.md)) | |

**Not created, or not readable from the account.**
- **Not created:** the break-glass role ([break-glass.md](break-glass.md)), the image-signing key and the CI release role ([image-push.md](image-push.md)).
- **Blocks signing:** the organization's service control policy denies GitHub OIDC providers, so CI cannot sign images in this account.
- **Unknown:** GuardDuty, Security Hub and the cross-Region backup copy. The organization's service control policy denies even reading them
  from this account, so their state is unknown, not "off".

## Runbooks: last run against a real environment

| Runbook | Last real run | Note |
| --- | --- | --- |
| [staging-plan-review.md](staging-plan-review.md) | Staging, 2026-10-29 to 2026-10-30 | Stages A to C and the SES change |
| [staging-rehearsal.md](staging-rehearsal.md) | Staging, 2026-10-30 | Logins, schema and the first organization exist |
| [frontend-publish.md](frontend-publish.md) | Staging, 2026-10-30 | |
| [image-push.md](image-push.md) | Never through CI | Three images pushed by hand, the latest on 2026-10-31 (see above) |
| [backup-and-restore.md](backup-and-restore.md) | Logical restore drilled locally (2026-10-07) | RDS point-in-time restore never drilled |
| [offsite-backups.md](offsite-backups.md) | Emulator only | |
| [break-glass.md](break-glass.md) | Never | The role does not exist |
| [ledger-watch.md](ledger-watch.md) | Alarm exists in staging | Never fired on purpose |
| [terraform-state.md](terraform-state.md) | Bootstrap applied (the bucket exists) | State recovery never drilled |
| [staging-freshness.md](staging-freshness.md) | Staging, 2026-11-07 | Applied, invoked by hand, and a finding, a refused read and a failed publish each caused once on purpose (T017). `freshness-check-missed` not yet seen |

## Checking it again (read-only)

**Before planning anything against staging**, run `scripts/staging/staging-status.sh` (founder-run, read-only; spec 027). It compares
live staging with `docs/ops/staging-expected.json` on `origin/main`, runs `terraform plan -lock=false -detailed-exitcode` on the backend
clone, lists the Terraform merged after the applied commit, marks saved plans made at another state serial as stale (one already applied
with exit 0 is listed as applied and does not count: `apply.sh` never runs a plan twice; a failed apply does count), and shows who holds
the stack claim. It prints identifiers and counts, never a state, plan or variable value, and exits 0 only when there is nothing to do.
It builds nothing: when a Lambda bundle in the clone is missing or older than its source, the plan row says "not run" and names the
Lambda; `plan.sh` builds every bundle before it plans.
A plan for staging quotes its table; a session that has not seen it does not know what staging runs. Its live values (the account, the
clone, the Terraform binary and data directory) come from the private `~/telesphoros-private/staging/stack.env`, described in the script's
header. It plans with the same `current.tfvars` the release steps read, and only while that file matches its recorded sha256.

The single commands below are what it runs, for reading one thing by hand. Run these with the staging identity, and confirm that identity first. The reports and audit bucket names end in the account id, so read them
from the console or `aws s3api list-buckets`; they are not written here.

```bash
aws sts get-caller-identity --query Arn
```

```bash
aws ecs describe-services --region us-east-2 --cluster telesphoros-staging-api --services telesphoros-staging-api telesphoros-staging-worker --query 'services[].[serviceName,desiredCount,runningCount,taskDefinition]'
```

```bash
aws rds describe-db-instances --region us-east-2 --db-instance-identifier telesphoros-staging --query 'DBInstances[].[DBInstanceClass,EngineVersion,MultiAZ,BackupRetentionPeriod]'
```

```bash
aws cloudwatch describe-alarms --region us-east-2 --alarm-name-prefix telesphoros-staging --query 'length(MetricAlarms)'
```

```bash
aws cloudtrail get-trail-status --region us-east-2 --name telesphoros-staging-audit --query IsLogging
```

A read the organization's policy refuses is reported as unknown here, never as absent.
