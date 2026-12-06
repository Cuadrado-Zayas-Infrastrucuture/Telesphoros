# Post-quantum readiness: inventory and plan

Status: **plan only, awaiting the founder's approval** (working agreement 1). Nothing in this document is built or applied. Written
2026-12-04 from `main` `e8dc715`, by reading the repository only: no code was run, and nothing in AWS was read.

## Why

A quantum computer large enough to break RSA and elliptic curves does not exist yet. Traffic recorded today can be decrypted once one does
("harvest now, decrypt later"), so **key exchange on links that carry long-lived secrets** is the urgent part. Signatures can only be forged
once such a machine exists; they matter later, except where a signature is kept as evidence for years.

What the inventory below found:

- **No code encrypts with RSA or ECC, and none runs Diffie-Hellman itself.** Every encryption at rest is AES-256-GCM, HMAC-SHA-256 or KMS
  `SYMMETRIC_DEFAULT`, which already resist quantum attacks.
- The exposure is the **TLS key exchange** under the application's own connections (KMS, Secrets Manager, S3, Bedrock, RDS), plus four
  ECDSA/RSA **signature** schemes.
- The browser-facing load balancer already offers hybrid ML-KEM (`ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`, `api-edge.tf:192`).
- No SHA-1 and no AES-128 in code. MD5 once, for a protocol integrity header.

## Before anything touches staging

Slices A and B change what staging runs. Per "Checking it again" in [environments.md](../../ops/environments.md), the founder runs
`scripts/staging/staging-status.sh` and its table is quoted here before either slice is planned in detail.

> _Table not yet run. To be pasted by the founder._

## Slices

Each slice is one draft pull request off `main`, never stacked, and stops for review (working agreement 2). The order is by exposure.

### Slice A: a runtime that offers ML-KEM in TLS

**Goal.** The API, worker, ai-service and Lambdas offer hybrid `X25519MLKEM768` on every outbound TLS connection, so endpoints that accept
it (AWS KMS and Secrets Manager do) negotiate it. This covers inventory rows 1, 2, 6, 7 and 8. Row 1 matters most: KMS
`GenerateDataKey`/`Decrypt` return the **plaintext per-patient data keys** for name and date of birth.

**Touches.**
- The Node runtime: `infrastructure/docker/api.Dockerfile` (both `FROM` lines and their digest pins), `.nvmrc`, CI's Node setup, and the
  Lambda runtime in Terraform.
- The ecosystem guards that pin those versions.
- Docs: STATUS.md "Running things locally" (which also still says 22.22.0 while `.nvmrc` says 22.23.5).

**Does not touch.** Any cipher, key, schema or application code path, unless the upgrade forces it.

**First step, a check in the sealed sandbox (read-only).** Before writing the upgrade:
1. On the current image, record `process.versions.openssl` and whether `X25519MLKEM768` is in Node's default TLS groups. If Node 22 already
   bundles OpenSSL 3.5 with that group on by default, slice A shrinks to slice A's verification alone.
2. On a Node 24 LTS candidate, check the same two things.

**Known risk.** STATUS.md says the lab-report matcher refuses a different Unicode version (#352 checks NFC at load). A new Node line may
carry a newer ICU and Unicode version. The slice must find that check and either show the version is unchanged or stop and ask.

**Verified by.**
- A test that runs a local TLS server limited to `X25519MLKEM768` and shows the application's TLS client connects.
- Defect injection: the same test with the client limited to classical groups must fail.
- All three backend tiers, the worker suite, the image rehearsal (`infrastructure/docker/rehearsal.cjs`), and every required CI check.
- On staging, after a release (founder-run), one handshake from the task to the KMS endpoint, with the negotiated group recorded.

**As built, step 1 (2026-12-06).** The first step is a check, written as tests, because this session has no sealed sandbox and code
may not run on the host. Two checks, neither changing the runtime:
- `apps/backend/test/post-quantum-tls.spec.ts` (the in-memory tier, on CI's Node 22.23.5): a loopback server that accepts **only**
  `X25519MLKEM768`. Node's default client must connect, and so must the application's own KMS provider (`createFieldKeyProvider`, in a
  child process, fetching a data key). Defect injection: a client limited to `X25519:P-256` is refused, and the server records the
  refusal. Control: that limited client connects to a server with Node's defaults. A separate case requires OpenSSL 3.5 or later.
- `infrastructure/docker/pq-tls-smoke.cjs`, run by the image rehearsal inside the built image with no network: the same three
  handshakes on the Node the image ships.

If both pass, Node 22.23.5 already offers ML-KEM by default and **D1 is not needed**: slice A then ends with the staging check below. If
they fail, slice A stops here for D1. Not covered by either: the Lambdas (`nodejs22.x` is a runtime AWS builds, not this image), and
whether the AWS endpoints accept the group (the founder's staging check).

**Result (CI, 2026-12-06, PR #584).** Both checks passed. The in-memory tier ran the spec on Node 22.23.5, and the image smoke reported
"Node v22.23.5, OpenSSL 3.5.9 offers X25519MLKEM768 by default; a client limited to classical groups is refused, and connects to a default
server". The OpenSSL is the one Node bundles; the runner's own `openssl` command is 3.0.13 and only made the throwaway certificates. So
**D1 is not needed**. Slice A's remaining steps are the founder's staging handshake and the Lambda runtime's OpenSSL.

### Slice B: ML-DSA for knowledge and clinical-review signatures

**Goal.** The two signatures kept as long-lived evidence move to **ML-DSA-65**:
- knowledge files (`packages/cpic-schema/src/knowledge.ts:103`, `apps/backend/src/services/knowledge/signatures.ts`, `cli.ts:122`);
- release clinical reviews (`scripts/staging/release/clinical-review.mjs`).

**Why now.** The `jan` and `kevin` ECC P-256 signing keys exist in staging since 2026-11-30, but `knowledge_signer_keys_on_api` is still
off, so no real trust list depends on them yet.

**Shape.**
- A new key per signer: KMS key spec `ML_DSA_65`, usage `SIGN_VERIFY`, in `infrastructure/terraform/knowledge-signing.tf`. A key spec cannot
  change in place.
- Knowledge schema 1.4 accepts algorithm `ml-dsa-65`, and the trust list accepts ML-DSA public keys.
- Clinical reviews move to message format `telesphoros-clinical-review/2`. It adds a **SHA-256 manifest of the candidate's files**, because
  the base and candidate commit IDs it signs today are SHA-1 (see the SHA-1 section).
- Old records stay verifiable under format 1 and ECDSA.

**Depends on.** ML-DSA verification in `node:crypto`, which slice A's runtime may provide. Otherwise a new pure-JS dependency (for example
`@noble/post-quantum`), which is a founder decision (D2). The exact KMS signing-algorithm and message-type names are confirmed against
AWS's KMS documentation in the slice, not assumed here.

**As built, part 2 of 3 (2026-12-06): clinical reviews.** `scripts/staging/release/clinical-review.mjs`, no Terraform and no staging
change. (Part 1, knowledge signatures, and part 3, the KMS keys, are separate pull requests.)
- Format 2 signs `telesphoros-clinical-review/2`, the base and candidate ids, and a fourth line: the SHA-256 of a manifest listing every file
  of the candidate by the SHA-256 of its bytes, its mode and its path. A record carries one ECDSA and one ML-DSA-65 signature by `kevin`.
- The gate verifies the ECDSA signature itself, as in format 1, and asks **KMS `Verify`** about the ML-DSA one (decided 2026-12-06): the
  release script runs from the repository root, which installs tools only, so it uses the `aws` CLI it already needs, not a library.
- The cutover follows the key (D4): format 1 passes only while `alias/telesphoros-staging-knowledge-signer-kevin-ml-dsa` does not exist,
  format 2 only once it does. A failed lookup (anything but NotFound) refuses both. Part 3 must create the key under that alias.
- Exceptions and no-change records are unchanged: they carry no signature.

**Verified by.**
- A KMS-free test that signs with a throwaway ML-DSA key and verifies.
- Defect injection: a changed byte, a wrong key, an ECDSA signature presented as ML-DSA, and one valid plus one invalid signature in
  dual-signing mode. Each must be refused.
- The Terraform guard tests and `profiles.tftest.hcl` extended to the new key spec.
- Staging: one `INFRA` apply creates the keys (founder-run). Turning `knowledge_signer_keys_on_api` on stays a separate decision.

**Decided 2026-12-06.** D2: `@noble/post-quantum` (pinned, 0.7.1) for ML-DSA, since Node 22 has none. D3: require both signatures
while both keys exist. D4: from the first release after the ML-DSA keys exist; the founder tells the signers.

**As built, part 1 of 3 (2026-12-06): knowledge signatures.** No Terraform and no staging change.
- `cpic-schema`: a signature's `algorithm` may be `ml-dsa-65` (exactly 4412 base64 characters), and a file may carry up to eight
  signatures (two per signer). Signatures sit outside the content hash, so no file's hash changes.
- `KNOWLEDGE_SIGNER_KEYS`: a signer is a PEM string (P-256, as before) or `{"ecdsa-p256-sha256": PEM, "ml-dsa-65": PEM}`. The ML-DSA
  key is read by its exact SPKI layout, since Node 22 cannot parse it. One key under two ids is refused for either algorithm.
- The loader counts a signer only when every algorithm they have a key for verified (D3).
- `knowledge:sign` reads the KMS key's spec: `ML_DSA_65` signs with `ML_DSA_SHAKE_256` over the RAW message, checks the result with the
  key's own public key, and prints an `ml-dsa-65` entry.
- The dependency is in `apps/backend` only. Jest compiles it like `jose` (ES modules only).

Part 2: clinical reviews (`telesphoros-clinical-review/2` with the SHA-256 manifest). Part 3: the `ML_DSA_65` KMS keys in Terraform, after
the founder's `staging-status.sh` table.

**As built, part 3 of 3, code only (2026-12-06).** The founder chose to merge the Terraform with its switch off, and to plan turning it on
once the `staging-status.sh` table is in hand. So this part changes nothing in staging when merged, except for one output.
- `knowledge_signer_ml_dsa` (off by default; refused while no signer is named) gives each signer an `ML_DSA_65` `SIGN_VERIFY` key with the
  same one-signer key policy, alias `alias/<name>-knowledge-signer-<id>-ml-dsa`. That is the alias part 2 looks up for `kevin`.
- With it on, `KNOWLEDGE_SIGNER_KEYS` carries `{"ecdsa-p256-sha256": PEM, "ml-dsa-65": PEM}` per signer. With it off, the value is
  unchanged.
- `SIGNER-KEYS-ON` (`fence-plan.mjs`) and `verify.sh` accept that form. `verify.sh` compares each key with what KMS holds.
- One side effect of merging: the new output `knowledge_signer_ml_dsa_key_arns` (empty) is merged Terraform not yet applied, so the next
  release starts with an INFRA plan whose only change is that output.
- **Not done, founder-run, needs the table first:** turning it on ([knowledge-signing.md](../../ops/knowledge-signing.md#ml-dsa-65-keys-post-quantum)).
  If the API already carries signer keys, `SIGNER-KEYS-OFF` comes first. Telling the signers (D4) comes before the INFRA apply, since the clinical
  review moves to format 2 the moment Kevin's key exists.

### Slice C: MD5 cleanup in off-site backups

**What uses MD5.** `apps/backend/src/db/offsite.ts:212` hashes each uploaded file with MD5 for `Content-MD5` and compares it with the
ETag. The comment calls it a protocol integrity check, not a security control.

**Change.** Also send an S3 SHA-256 checksum (`ChecksumAlgorithm: 'SHA256'`) and check what the provider returns. Keep `Content-MD5` while
the provider is unknown: [offsite-backups.md](../../ops/offsite-backups.md) leaves the provider open, and not every S3-compatible store
supports the additional checksums (D5).

**As built (2026-12-06).** The founder chose to keep MD5 (D5). The upload code already turns the SDK's checksum headers off, because
several providers refuse them, and a test pins that against a strict stand-in provider. So the SHA-256 checksum is **opt-in**:
`BACKUP_S3_SHA256_CHECKSUM=true`, off by default.
- When it is on, every PutObject also carries `x-amz-checksum-sha256` as a plain header (no trailer, no `aws-chunked` body), beside
  `Content-MD5`. The upload is refused unless the provider returns the same value.
- A provider that ignores the checksum is a failure, not a pass. `backup-check`'s canary proves the setting against the real provider.

**Verified by.** The offsite tests against the S3 emulator. Defect injection: a corrupted body must fail on the SHA-256 check alone.
The emulator echoes checksums without checking them, so the stand-in provider injects the faults: a different SHA-256 with a correct MD5
ETag, and no SHA-256 at all. Each must be refused. A strict provider refuses the header, which is why it is off by default.

### Slice D: AES-256 only on the database link

**Change.** `apps/backend/src/db/tls.ts:64` adds TLS 1.3 suite `TLS_AES_256_GCM_SHA384` alone to the client settings.

**Limits.** libpq has no client setting for TLS 1.3 suites, so `pg_dump`/`pg_restore` (`pg-process.ts`) keep the server's choice. Say so
in the docs rather than pretend otherwise.

**Verified by.** `apps/backend/test/db/tls.pg-spec.ts` extended. Defect injection: a server offering AES-128 only must be refused.

**As built (2026-12-06).** `DATABASE_CIPHERS` in `src/db/tls.ts` offers `TLS_AES_256_GCM_SHA384` (TLS 1.3) and the two ECDHE AES-256-GCM suites
(TLS 1.2), so a server that stops at TLS 1.2 still connects. The API, the worker and every tool build their connection through
`pgClientConfig`, so the one change covers them all. `test/db/tls.pg-spec.ts` covers:
- the negotiated suite is checked;
- a server offering AES-128 only is refused, with a control that connects without the cipher list;
- a TLS 1.2-only AES-256 server connects.

**Staging.** This changes what the API and worker offer RDS. It takes effect at the next release of an image built from it. After that release,
the founder confirms the API answers `ready` (the release runbook's normal check); a refused handshake would show there as no database
connection.

## Not planned: waiting on someone else

Re-checked when this document is next reviewed, and at least every three months.

| What | Where | Waiting on |
|---|---|---|
| RDS link key exchange | `db/tls.ts:64`, `database.tf:28` | RDS PostgreSQL offering ML-KEM groups |
| Load balancer ↔ task hop | `main.ts:18`, `config/listener-tls.ts:6` | The load balancer offering ML-KEM to targets (slice A makes the task side ready) |
| Browser ↔ S3 presigned transfers | `object-storage/s3-object-storage.ts:103` | S3 endpoint support |
| Image signing (ECC P-256, key not created) | `signing.tf:266`, `scripts/staging/verify-image.mjs:93` | cosign's KMS signer supporting ML-DSA |
| Cognito access tokens (RS256, 15 minutes) | `auth/cognito-token-verifier.ts:47` | AWS Cognito |
| SMART pilot identity tokens (RS256) | `packages/smart-pilot/src/client.ts:101`, `:117`, `:124` | The EHR |
| ACM certificates (RSA-2048 by default) | `api-edge.tf:47`, `web.tf:91` | ML-DSA certificates in the public web PKI |
| RDS CA bundle (RSA-2048, RSA-4096, ECC P-384 roots) | `infrastructure/docker/global-bundle.pem` | AWS |
| AES-128 suites in AWS-managed TLS policies | `api-edge.tf:192`, `web.tf:211` | AWS. The load balancer has no custom policies |
| Git commit IDs are SHA-1 | `clinical-review.mjs:28`, commit-pinned releases | GitHub supporting SHA-256 repositories (slice B adds a SHA-256 manifest meanwhile) |

## Decisions only the founder can make

- **D1.** Move to Node 24 LTS for the image, CI and Lambdas, if slice A's sandbox check shows Node 22 cannot offer ML-KEM.
- **D2.** Where ML-DSA verification comes from, if the runtime lacks it: wait, or add a pure-JS library as a new dependency.
- **D3.** Slice B: during the transition, replace ECDSA with ML-DSA, or **require both** (recommended: both, until ML-DSA has been through
  one real release).
- **D4.** Slice B: whether new review records are signed by Kevin's new ML-DSA key only from the next release on, and how the change is
  announced to the signers.
- **D5.** Slice C: keep `Content-MD5` until the off-site provider is chosen (recommended), or require SHA-256 checksum support from the
  provider. **Decided 2026-12-06: keep MD5.**
- **D6.** The order of the slices. Recommended: A, B, C, D.

## Appendix: inventory

Line numbers are as of `e8dc715`.

### Long-lived secrets: TLS key exchange (ECDHE/X25519 → ML-KEM)

| # | file:line | What it protects | Now |
|---|---|---|---|
| 1 | `apps/backend/src/patient-demographics/field-key-provider.ts:119`, `:129`, `:151` | KMS responses carrying plaintext per-patient data keys | Swap now (slice A) |
| 2 | `apps/backend/src/db/provision-secrets.ts:12`; `api-compute.tf:525-526` | Secrets Manager: database passwords, `IDENTIFIER_DIGEST_KEY`, `INVITATION_DIGEST_KEY`, TLS key | Swap now for the CLI (slice A). The ECS agent's own fetch is AWS's |
| 3 | `apps/backend/src/db/tls.ts:64`, `db/pg-process.ts:25-27`, `infrastructure/terraform/database.tf:28` | API and worker ↔ RDS: all patient data | Wait (RDS) |
| 4 | `apps/backend/src/main.ts:18`, `config/listener-tls.ts:6` | Load balancer ↔ API task | Wait (load balancer) |
| 5 | `apps/backend/src/object-storage/s3-object-storage.ts:103` | Browser ↔ S3 lab-report transfers | Wait (S3) |
| 6 | `apps/worker/src/main.ts:40`, `reports/intake/cleanup.ts:48`, `db/s3-evidence-storage.ts:41` | Server ↔ S3 | Swap now (slice A), where S3 accepts it |
| 7 | `apps/ai-service/src/model-clients/bedrock.ts:125` | Prompts to Bedrock | Swap now (slice A) |
| 8 | `apps/backend/src/db/offsite.ts:166` | Backup upload (payload already AES-256-GCM) | Swap now (slice A), low priority |
| 9 | `infrastructure/terraform/api-edge.tf:192` | Browser ↔ API load balancer | Done: hybrid ML-KEM policy |
| 10 | `infrastructure/lambda/staging-freshness/src/index.ts:16`, `:86` | GitHub reads, public data | Low priority |

### Signatures (ECDSA/RSA → ML-DSA)

| file:line | What it protects | Now |
|---|---|---|
| `knowledge-signing.tf:81`, `services/knowledge/signatures.ts:62`, `:98`, `cpic-schema/src/knowledge.ts:103`, `services/knowledge/cli.ts:122` | Clinical knowledge integrity (ECC P-256 KMS keys) | Swap now (slice B) |
| `scripts/staging/release/clinical-review.mjs:27-28`, `:119` | Release clinical reviews, kept as evidence | Swap now (slice B) |
| `signing.tf:266`, `scripts/staging/verify-image.mjs:93` | Image signing (key not created) | Wait (cosign) |
| `auth/cognito-token-verifier.ts:47` | Cognito RS256 tokens | Wait (AWS) |
| `packages/smart-pilot/src/client.ts:101`, `:117`, `:124` | SMART pilot RS256 tokens | Wait (EHR) |
| `api-edge.tf:47`, `web.tf:91` | ACM certificates | Wait (web PKI) |
| `infrastructure/docker/global-bundle.pem` | RDS CA trust | Wait (AWS) |

**Test code only, no action:**
- `packages/fake-idp/src/index.ts:86`
- `packages/smart-pilot/test/synthetic-ehr.js:12`
- `apps/backend/test/db/tls.pg-spec.ts:102`
- `infrastructure/docker/rehearsal.cjs:42-46`
- `infrastructure/terraform/api-compute.guard.test.mjs:631`
- `apps/backend/test/helpers/knowledge.ts:87`

### SHA-1 and MD5

- **MD5 in `apps/backend/src/db/offsite.ts:212`:** slice C.
- **`md5(prosrc)` in migrations 0030 (line 29) and 0073 (line 23): no action.** Each is a one-time precondition inside a `DO` block that
  checked a function body before replacing it. Nothing of it remains in the database, and applied migrations are immutable (checksummed in
  `migrator.ts:89`).
- **SHA-1:** none in code. FHIR R4 `Attachment.hash` is deliberately not used (`docs/fhir-cds-hooks.md:21`). Git commit IDs are SHA-1
  (see "Not planned").
- **Also noted:** `apps/backend/src/db/backup.ts:38` keeps the legacy AES-256-CBC format, which has no integrity check, for restoring old
  backups. Remove it once none remain. That decision belongs to the backup runbook, not this plan.

### AES-128

None in code. It appears only in AWS-managed TLS policies (see "Not planned") and on the database link (slice D). The S3 `AES256` settings
in `storage.tf:247` and `web.tf:78` are already AES-256.

### Outside the repository

- CloudFront viewer TLS: AWS decides on ML-KEM. The certificate is ACM RSA-2048.
- ACM.
- KMS: the root of trust, and the ECC signer keys in staging.
- Cognito: RS256 token keys, hosted sign-in TLS, TOTP MFA (HMAC-SHA1 per RFC 6238).
- SES DKIM (RSA, Easy DKIM) and SMTP TLS.
- Secrets Manager and the ECS agent.
- RDS server TLS and its CA.
- Cloudflare DNS (DNSSEC not visible from the repository).
- Vercel preview TLS.
- Bedrock.
- GitHub: SHA-1 commits, git transport, Actions OIDC (blocked today by the service control policy).
- The founder's and signers' workstations, AWS sign-in and MFA devices.
