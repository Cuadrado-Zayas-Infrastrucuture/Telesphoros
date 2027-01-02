# Telesphoros

CPIC-guided pharmacogenomic (PGx) decision support at the point of care.
Cuadrado Zayas Infrastructure LLC, San Juan, PR.

> **Clinical disclaimer.** This is a clinical decision *support* service. It
> does not prescribe, dispense, or replace clinician judgment. Recommendations derive
> from versioned CPIC guidelines in `knowledge/`; any model output is grounded in
> those rules and disabled until clinical sign-off.

**Status:** under construction, **synthetic data only**. Real-data and clinical-use release gates remain closed. The reader and the engine
that run the lab-report pipeline are test-only and nothing here is approved for clinical use. What is built, what is in flight and what is
waiting on a person: [docs/STATUS.md](docs/STATUS.md).

## Licence

Telesphoros is proprietary software of Cuadrado Zayas Infrastructure LLC.
This repository is public for transparency, partner review, and approved
engineering contributions. It is not released under an open-source licence.
Public visibility does not grant a general licence to run, modify,
redistribute, or commercially exploit company-owned software. See
[LICENSE](LICENSE); rights under applicable law, third-party licences, and
GitHub's applicable terms remain unaffected.

Local evaluation and development require prior written permission unless
already permitted by applicable law or a separate written agreement. Request
permission at jan@cuadradozayasinfrastructure.com. The setup instructions
below are for people who have the required permission and do not themselves
grant a licence. No clinical use is approved.

The ontology layer is the company's intellectual property and is not in
this repository. Outside code contributions remain subject to the
contributor agreement hold in [CONTRIBUTING.md](CONTRIBUTING.md).

## Start here

Follow [the quick start](docs/start-here.md) to run the local storage demo: sign in, add a synthetic patient, upload a repository fixture and
find it in Reports. It uses a disposable PostgreSQL cluster, a local S3 emulator and the fake identity provider. Clinical processing stays disabled.
Then use [the documentation map](docs/README.md), [architecture](docs/architecture.md) and [glossary](docs/glossary.md).

Before you touch staging or ask for a credential, read [what runs in AWS](docs/ops/environments.md) (the record that wins over older pages) and
[team access](docs/ops/team-access.md) (what needs no credentials, and what waits for one). Which build shows which screen:
[current supported modes](docs/product-capabilities.md#current-supported-modes-2026-11-07).

## How it fits together

Telesphoros is one API, one database, one bucket of report files and a separate worker. A clinician never reads anything the API did not first
store as a record that can no longer be edited, and every stored file is pinned to one exact version. In the picture, solid boxes run in every
build; dashed boxes are in the code but stay off until a switch turns them on.

```mermaid
---
config:
  flowchart:
    wrappingWidth: 220
---
flowchart TB
  idp["<b>Identity provider</b><br/>Cognito, or the<br/>fake one in tests"]:::edge
  browser(["<b>Browser</b><br/>apps/frontend"]):::edge
  know[("<b>Knowledge</b><br/>guideline files,<br/>loaded at start")]:::store

  subgraph api["apps/backend: the NestJS API, under /api/v1"]
    direction LR
    gate["<b>Request gate</b><br/>rate limit, token,<br/>membership, role"]:::proc
    modules["<b>Domain modules</b><br/>patients, reports,<br/>follow-ups, members"]:::proc
    assess["<b>Assessment</b><br/>review, phenotype engine,<br/>recommendation engine"]:::proc
    ledger["<b>Ledger writer</b><br/>one event per record,<br/>same transaction"]:::proc
    gate --> modules --> assess --> ledger
  end

  issuer["<b>Issuer</b><br/>short-lived capabilities"]:::off
  pg[("<b>PostgreSQL 16</b><br/>row-level security,<br/>insert-only records,<br/>hash-chained ledger,<br/>job queue and outbox")]:::store
  s3[("<b>S3, versioned</b><br/>report files")]:::store

  evalworker["<b>Evaluation worker</b><br/>the same assessment,<br/>from the queue"]:::off
  worker["<b>apps/worker</b><br/>upload sweep,<br/>stored-file checks,<br/>capability cleanup"]:::proc

  idp -->|"sign-in, access token"| browser
  browser -->|"HTTPS, access token"| api
  know --> api
  api -.->|"capability"| issuer
  api -->|"records and ledger events"| pg
  api -->|"validated uploads"| s3
  pg -.->|"queued request"| evalworker
  pg -->|"outbox event, then a job"| worker
  s3 -->|"pinned version, read back"| worker

  style api fill:none,stroke:#368798,stroke-width:1px
  classDef edge fill:#f1f3f5,stroke:#6b7785,stroke-width:1.5px,color:#1f2933
  classDef proc fill:#e6f1f4,stroke:#368798,stroke-width:1.5px,color:#0f2f38
  classDef store fill:#f5efe3,stroke:#a8843f,stroke-width:1.5px,color:#3b2f14
  classDef off fill:#fafafa,stroke:#8a8f98,stroke-width:1.5px,stroke-dasharray:5 4,color:#3a3f47
```

| Part | What it guarantees | Where to read it |
| --- | --- | --- |
| **Browser app** | React, with every page loaded on demand and gated by role in the router. Sign-in is the authorization-code flow with PKCE. The access token is kept in memory only and sent as a bearer token. | [`routes.tsx`](apps/frontend/src/app/routes.tsx), [`authClient.ts`](apps/frontend/src/auth/authClient.ts) |
| **Request gate** | Four checks on every request, in this order: a per-address rate limit, the access token, the role the route asks for, a per-person rate limit. The token only proves who is calling and names one organization. What that person may do is read from their membership row each time, so a removal or a role change applies to the next request. | [`auth.module.ts`](apps/backend/src/auth/auth.module.ts), [`membership.service.ts`](apps/backend/src/auth/membership.service.ts), [auth](docs/auth.md) |
| **Organization boundary** | Each unit of work is one database transaction that first names the organization and the person. Row-level security is forced, so a query with no organization named sees no rows. A write checks the caller's membership once more just before it commits. | [`database.ts`](apps/backend/src/db/database.ts), [database](docs/database.md) |
| **Files as evidence** | An upload is staged and validated before anything is written to the bucket. The API then writes it once and records its size, type, SHA-256 and storage version. Later reads and download links name that version. | [`intake.service.ts`](apps/backend/src/reports/intake/intake.service.ts), [report evidence](docs/ops/report-evidence.md) |
| **Worker** | A separate process that shares only the database. A committed upload leaves an outbox event; the worker turns it into a job, reads the stored version back and compares it with what was recorded. It also closes abandoned uploads every hour, re-checks old files every day and removes expired capabilities. A mismatch is recorded as a finding: the worker repairs and deletes nothing. | [`main.ts`](apps/worker/src/main.ts), [`definitions.ts`](packages/jobs/src/definitions.ts), [jobs](docs/ops/jobs.md) |
| **Records and ledger** | Captures, reviews, evaluations and corrections are insert-only. Each one adds an event to its organization's hash chain as the last statement of the same transaction, so a record and its event commit together or not at all. A separate database login walks every chain at start and on a timer. If a chain is damaged, writes for that organization stop (503) while reads and the other organizations carry on. | [`ledger-writer.ts`](apps/backend/src/ledger/ledger-writer.ts), [`verifier.ts`](apps/backend/src/ledger/verifier.ts), [ledger watch](docs/ops/ledger-watch.md) |
| **Engines** | The phenotype engine turns a diplotype into a phenotype, and the recommendation engine looks the result up in the guideline. No model takes part. A result is one of five outcomes (`shown`, `held`, `abstained`, `no-published-recommendation`, `no-guideline`), each with a reason code, and the wording is copied from the guideline. | [`recommendation-engine.ts`](apps/backend/src/services/recommendation-engine/recommendation-engine.ts), [`vocabulary.ts`](packages/cpic-schema/src/vocabulary.ts), [outcomes](docs/design/outcomes-and-reason-codes.md) |
| **Issuer** (dashed) | An optional second service. It checks the caller's token again and issues a short-lived capability for their organization, which the API passes to the database with each transaction. | [`issuer/main.ts`](apps/backend/src/issuer/main.ts) |
| **Evaluation worker** (dashed) | An optional process that runs evaluations from the queue instead of inside a request. It starts the same application without a listener. | [`evaluation-worker.ts`](apps/backend/src/evaluation-worker.ts) |

## The life of a report

A report reaches a clinician in three stages. Each stage leaves a record, and the next stage refuses to run if that record has changed or is
no longer the latest.

```mermaid
sequenceDiagram
  autonumber
  actor C as Clinician
  actor R as Reviewer
  participant A as API
  participant D as PostgreSQL
  participant S as S3
  participant W as Worker

  rect rgba(54, 135, 152, 0.10)
    Note over C,W: Stage 1. Store the file as evidence
    C->>A: Send the report file
    Note over A: Validate before<br/>any bucket write
    A->>S: Write once
    S-->>A: Storage version
    A->>D: Commit hash and version,<br/>with an outbox event
    D-->>W: The event becomes a job
    W->>S: Read that version back
  end

  rect rgba(168, 132, 63, 0.10)
    Note over C,W: Stage 2. A second person reviews
    R->>A: Confirm the patient link,<br/>decide each finding
    A->>D: Add the review
  end

  rect rgba(54, 135, 152, 0.10)
    Note over C,W: Stage 3. Evaluate and record
    C->>A: Ask for the assessment
    Note over A: Phenotype engine, then<br/>recommendation engine
    A->>D: Store the result and its<br/>ledger event together
    A-->>C: Outcome, reason code<br/>and citation
  end
```

Two integrations follow this shape. Both are off by default and both use synthetic data only:

- **Lab-report pipeline** (`LAB_REPORT_PIPELINE`). A PDF is captured as text, a reviewer accepts or rejects the capture, and the reader and the
  adapter turn the text into engine input. Production refuses this switch, and the reader engine is private, so the public checkout cannot run it.
  Details: [lab-report reader](docs/lab-report-reader.md).
- **Synthetic assessment** (`SYNTHETIC_ASSESSMENT`). A structured JSON report is reviewed finding by finding and then assessed. It was built for the
  synthetic staging environment. Details: [architecture](docs/architecture.md#the-synthetic-assessment-synthetic-staging-only-spec-032-s3) and
  [switching it on and off](docs/ops/synthetic-assessment-switch.md).

With both off nothing is evaluated: the [local storage demo](docs/start-here.md) exercises the upload in stage 1 only.

What to remember about each stage:

1. **Store.** The file's identity is fixed at commit. The database refuses a later change to it, and the worker's check is a second, independent
   read of the same version.
2. **Review.** The review is independent: the reviewer is not the person who uploaded the report or saved its evidence. `reviewer` is its own
   role and no other role implies it, so an `admin` alone cannot accept a report.
3. **Evaluate.** An incomplete, conflicting or unsupported finding is held; nothing is inferred. Afterwards an evaluation is never edited: a
   retraction or a replacement is a new record, and the evaluation's state is read from those records
   ([records and corrections](docs/design/records-and-corrections.md)).

## Switches

Everything clinical is off until someone turns it on, and the API refuses to start on a combination that does not make sense. The defaults and
the rules are in [`env.ts`](apps/backend/src/config/env.ts).

| Switch | Turns on | Default | Rule |
| --- | --- | --- | --- |
| `LAB_REPORT_PIPELINE` | PDF capture, review and evaluation | `disabled` | Refused in production |
| `SYNTHETIC_ASSESSMENT` | Review and assessment of structured reports | `disabled` | Refused together with the pipeline; needs PostgreSQL and S3 |
| `ASSESSMENT_KNOWLEDGE` | Which guideline files the assessment reads: `synthetic` or `signed` | `synthetic` | `signed` needs the signer keys and two valid signatures per file |
| `EVALUATION_REQUESTS` | Evaluations through the queue | `disabled` | Refused in production |
| `MEDICATION_WRITES` | Recording a patient's medications | `disabled` | |
| `FOLLOWUP_WRITES` | Recording follow-ups | `disabled` | Has no effect in production |
| `TREATMENT_EPISODE_WRITES` | Recording treatment episodes and structured outcomes | `disabled` | Refused in production unless `SYNTHETIC_ASSESSMENT=enabled` |
| `HELP_MODEL` | Model-written answers in Help | `disabled` | Also needs the founder's clinical hold lifted ([help model switch](docs/ops/help-model-switch.md)) |
| `ISSUER_URL` | Asking the issuer for a capability on every request | unset | |

Production also refuses the development defaults: sign-in must be Cognito, the store must be PostgreSQL, files must be in S3 and rate limiting
must be on. The frontend has matching build-time flags; which build shows which screen is in
[product capabilities](docs/product-capabilities.md#current-supported-modes-2026-11-07).

## Infrastructure overview

This is the AWS application design declared in Terraform. Enabled components depend on the deployment profile and feature flags;
live deployment and operational acceptance are recorded separately in the [hosting](docs/ops/api-hosting.md) and
[staging](docs/ops/staging-rehearsal.md) procedures. The two hosting groups in the picture are named after the Terraform variables that
create them, and both default to `false`. Everything outside them is declared in every profile, except the dashed boxes.

```mermaid
---
config:
  flowchart:
    wrappingWidth: 220
---
flowchart TB
  browser(["Browser"]):::edge

  subgraph hosting["enable_api_hosting"]
    direction TB
    edge["Application Load Balancer<br/>with AWS WAF"]:::proc
    api["ECS Fargate<br/><b>API</b>"]:::proc
    issuer["ECS Fargate<br/><b>issuer</b><br/>enable_issuer"]:::off
    worker["ECS Fargate<br/><b>worker</b>"]:::proc
    edge -->|"HTTPS"| api
    api -.->|"capability"| issuer
  end

  subgraph signin["Sign-in"]
    direction TB
    auth["Cognito<br/>MFA required"]:::proc
    notifier["Lambda<br/>password-change notice"]:::proc
    auth --> notifier
  end

  subgraph web["enable_web_hosting"]
    direction TB
    cdn["CloudFront"]:::proc
    site[("Private S3<br/>frontend files")]:::store
    cdn --> site
  end

  db[("RDS PostgreSQL 16<br/>never public")]:::store
  files[("S3 report files<br/>versioned, Object Lock")]:::store
  fresh["Lambda<br/>daily freshness check<br/>synthetic profile only"]:::off
  alarms["CloudWatch alarms<br/>API, worker and database,<br/>to one SNS topic"]:::proc
  trail["CloudTrail<br/>to a locked audit bucket"]:::proc

  browser -->|"HTTPS API"| hosting
  browser -->|"sign in"| signin
  browser -->|"web app"| web
  hosting -->|"records, ledger, jobs"| db
  hosting -->|"report files, by version"| files
  db --> alarms
  fresh -.-> alarms
  files -->|"every read and delete"| trail

  style hosting fill:none,stroke:#368798,stroke-width:1px
  style signin fill:none,stroke:#8a8f98,stroke-width:1px
  style web fill:none,stroke:#8a8f98,stroke-width:1px
  classDef edge fill:#f1f3f5,stroke:#6b7785,stroke-width:1.5px,color:#1f2933
  classDef proc fill:#e6f1f4,stroke:#368798,stroke-width:1.5px,color:#0f2f38
  classDef store fill:#f5efe3,stroke:#a8843f,stroke-width:1.5px,color:#3b2f14
  classDef off fill:#fafafa,stroke:#8a8f98,stroke-width:1.5px,stroke-dasharray:5 4,color:#3a3f47
```

- **Declared in every profile:** sign-in and its password-change notice, the database, the report bucket, the audit trail and the alarm topic.
  The database is never public. The report bucket and the audit bucket use Object Lock, and CloudTrail records every read and delete of a
  report file.
- **`enable_web_hosting`:** CloudFront in front of a private bucket that holds the built frontend.
- **`enable_api_hosting`:** the load balancer, the API and the worker, with their secrets in Secrets Manager and their images in ECR. The API,
  the worker and the issuer run the same image with different commands, and the services start only once an image is named. The API scales
  on CPU ([autoscaling](infrastructure/terraform/api-autoscaling.tf)).
- **Dashed:** the issuer has its own switch (`enable_issuer`) and TLS prerequisites. The [freshness check](docs/ops/staging-freshness.md)
  exists only in the synthetic profile: once a day it compares what runs with what the repository expects, and it can change nothing.
- **Not drawn:** the release path. Images reach the registry only from the release job, which assumes its role through OIDC and signs what
  it pushed ([image push](docs/ops/image-push.md)). The KMS keys, the monthly budget and the off-site backup copies are in the files linked below.

Uploads pass through the API; a download is a signed link that names an exact stored file version, and only the local-storage build offers one
today. Cognito establishes identity, while database membership supplies authority.

The production profile uses operator-supplied private application/database subnets. The optional synthetic network uses public subnets
and task IPs for a disposable rehearsal; RDS remains non-public in both profiles. See [network/profile rules](infrastructure/terraform/profile.tf).

Supporting infrastructure includes [ECR and image signing](infrastructure/terraform/signing.tf), [KMS encryption](infrastructure/terraform/kms.tf),
[CloudTrail audit evidence](infrastructure/terraform/audit.tf) and the separate [S3/KMS Terraform state root](infrastructure/terraform-state/README.md).
Resource and connection sources: [web](infrastructure/terraform/web.tf), [API edge](infrastructure/terraform/api-edge.tf),
[API compute](infrastructure/terraform/api-compute.tf), [database](infrastructure/terraform/database.tf), [report storage](infrastructure/terraform/storage.tf),
[worker](infrastructure/terraform/worker.tf) and [issuer](infrastructure/terraform/issuer.tf). Deployment prerequisites are in the
[Terraform guide](infrastructure/terraform/README.md).

## Layout
| Path | Purpose |
| --- | --- |
| `apps/frontend` | Clinician-facing UI (Vite, React, Tailwind). Entry: [`src/main.tsx`](apps/frontend/src/main.tsx), then [`src/app/routes.tsx`](apps/frontend/src/app/routes.tsx) |
| `apps/backend` | NestJS API: tenancy, authentication, reports and uploads, the lab-report pipeline, the records and audit ledger, the phenotype and recommendation engines, backup and restore. Entry: [`src/main.ts`](apps/backend/src/main.ts), then [`src/app.module.ts`](apps/backend/src/app.module.ts). It also holds two optional entry points: the [issuer](apps/backend/src/issuer/main.ts) (its own enable switch) and the gated [evaluation worker](apps/backend/src/evaluation-worker.ts) |
| `apps/worker` | A separate process: the queue consumers and the scheduler (upload sweep, stored-file checks, expired-capability removal). Entry: [`src/main.ts`](apps/worker/src/main.ts). Not the same thing as the evaluation worker above. See [jobs](docs/ops/jobs.md) |
| `apps/ai-service` | A **library**, not a service: synthetic control flow, explanation contracts, policy/budget checks and evaluations. It has no process and no deployment. It exports Help's lane and a Bedrock adapter, which the backend builds only when `HELP_MODEL` is on and the clinical hold is lifted |
| `packages/` | `shared-types` (API contracts), `cpic-schema` (knowledge and engine schemas), `jobs` (queue and runner primitives the backend and worker share), `help-content` (reviewed help text and glossary), `fhir-utils` (FHIR Genomics Reporting and HL7 v2 builders and parsers, used by the backend's lab-orders module), `fake-idp` (test identity provider, never deployed). Who imports what: [packages](packages/README.md) |
| `knowledge/` | Clinical-reference content and reader integration; real content and the optional reader remain gated. `knowledge/schemas` is an empty placeholder: the real schemas are in `packages/cpic-schema` |
| `sidecars/report-lookup` | Three files for the offline conformance tests of report lookup: a restricted JSON/hash oracle, its frozen vectors and a mutation test. They run in tests, never in the product ([results](docs/clinical-validation/report-lookup-offline-v1.md)) |
| `sidecars/report-reader` | **Not in this public checkout.** The Python wrapper for the imported reader engine is optional and private; see "What the public checkout can and cannot run" below |
| `tests/` | Hand-written expected results (`report_adapter`, `report_reader`, `clinical_scenarios`) and backup fixtures, plus `smart-pilot` (a local, synthetic-only SMART/FHIR rehearsal with its own [`src/start.ts`](tests/smart-pilot/src/start.ts): the one package you run rather than import). The browser suites are under `apps/frontend` |
| `data/` | **Synthetic data only**, including the test-only knowledge the adapter tests use |
| `infrastructure/` | Terraform application and state roots, deployment profiles and security guard tests |
| `scripts/` | Automation grouped by purpose: `local-storage/` (the demo), `local-review/`, `staging/` (release and status), `workspace-build/`, `lint/`. The root `package.json` exposes a subset as `pnpm` commands |
| `specs/` | Numbered feature specifications. Architecture decisions are in `docs/adr/`; what runs now is in [environments.md](docs/ops/environments.md) |
| `docs/` | Architecture, status, design specifications, operations runbooks |

### What the public checkout can and cannot run
| | Public checkout |
| --- | --- |
| Local storage demo, all default checks, the database/S3 tiers, the worker suites | Can run (disposable local services; see [start-here](docs/start-here.md) and the [verification matrix](docs/database.md#verification-matrix)) |
| The five backend specs of the imported reader engine, the local review demo, the lab-report pipeline | Cannot: the engine and `sidecars/report-reader` are private. The specs skip and print `[jest] ENGINE ABSENT`; `LAB_REPORT_PIPELINE=enabled` stops at start with a message naming the missing files ([why](docs/lab-report-reader.md#the-engine-is-optional)) |
| Anything in AWS, a staging release | Cannot without an individually provisioned role ([team access](docs/ops/team-access.md)) |

## Working on it
- Install: `pnpm install --frozen-lockfile` (pnpm 10.28.0; Node is pinned to an exact release in CI, see [docs/ops/ci-cd.md](docs/ops/ci-cd.md)).
- Checks that every pull request must pass: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm test:infra`, `pnpm test:ci-config`, `pnpm check:workflows`.
- The backend has **three test tiers**: in-memory (no services), PostgreSQL (`TEST_DATABASE_URL`, start one with
  `apps/backend/scripts/dev-postgres.sh start`), and PostgreSQL plus an S3 emulator (`TEST_S3_ENDPOINT`). CI runs the real-service tiers on every
  code pull request; the standalone PostgreSQL-store profile runs only in the nightly. A plain `pnpm test` skips the service tiers and says so.
  The command, prerequisite, skip notice and PR-versus-nightly coverage of each: the [verification matrix](docs/database.md#verification-matrix);
  see also [apps/backend/README.md](apps/backend/README.md).
- How we work, and the rules that are not negotiable: [CONTRIBUTING.md](CONTRIBUTING.md) and the working agreements in [docs/STATUS.md](docs/STATUS.md).

## Data rules
No real PHI in git or `data/`. Training data is synthetic or de-identified only. No secret is ever committed or printed.
