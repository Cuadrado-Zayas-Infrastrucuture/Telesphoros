# Knowledge signing keys

Audit CLIN-01. Under the production rules, a real reviewed knowledge file loads only with valid signatures from **two distinct signers**. The public keys of those signers must be in `KNOWLEDGE_SIGNER_KEYS` (format and checks: [cpic-integration.md](../cpic-integration.md#review-and-sign-off)).

This runbook creates one KMS key per signer and gives the API their public keys. **The founder runs it: an agent only prepares it.**

## What it creates (`infrastructure/terraform/knowledge-signing.tf`)

- **Keys:** one asymmetric KMS key per named signer: `ECC_NIST_P256`, `SIGN_VERIFY`, alias `alias/<name>-knowledge-signer-<id>`.
- **Post-quantum keys, off by default:** with `knowledge_signer_ml_dsa` on, each signer also gets an `ML_DSA_65` `SIGN_VERIFY` key, alias `alias/<name>-knowledge-signer-<id>-ml-dsa`, with the same one-signer key policy ([post-quantum plan](../design/plans/post-quantum-readiness.md), slice B). The loader and `knowledge:sign` already accept ML-DSA-65 keys and signatures. Turning it on is its own staging change: [ML-DSA-65 keys](#ml-dsa-65-keys-post-quantum) below.
- **Who can sign:** the key policy denies `kms:Sign` to every principal except that signer's role or user. Account administration stays with the account root, as for every key here.
- **What the API gets:** `KNOWLEDGE_SIGNER_KEYS` on the API task, built from the keys' public halves, once `knowledge_signer_keys_on_api` is on. It is not a secret.
- **Two plans, not one:** an INFRA plan may create the keys but never changes a task definition, and an IMAGE plan replaces the task definitions but never creates a key or turns on the switch: its variables may differ from `current.tfvars` by the two image lines only (`scripts/staging/release/release-check.mjs`). So the keys go out first with the switch off, and then the one-flag release mode `SIGNER-KEYS-ON` turns the switch on, on the running image (step 4).
- **Nothing by default:** with `knowledge_signers` empty, nothing is created and the variable is absent, so the API refuses any signed real file.
- **Cost:** about **$1 per key per month**, so **about $2/month** for two signers. Signing is a few KMS requests per released file.

## Each signer's own sign-in (synthetic staging)

A signer key may be used by one IAM principal only, and the account's administration role is shared by design, so each signer first needs an identity
that is theirs alone. `infrastructure/terraform/knowledge-signer-people.tf` creates one per person named in `knowledge_signer_people`:

- **An IAM user**, `<stack>-signer-<id>`, with no access key, no console password and no MFA device: Terraform never creates those, because each would
  put a secret in the state. The user may change their own password, set up their own MFA device, manage their own access keys and become their own
  signing role. Every other call is denied until the session has MFA.
- **A signing role**, `<stack>-knowledge-signer-<id>`, that only that user can become, with an MFA code at most an hour old, for at most an hour. It
  carries no policy: the key policy of that signer's key is what lets it sign. Its ARN is what `knowledge_signers` names for that id.
- **Synthetic staging only.** The plan refuses `knowledge_signer_people` in production, where signers sign in through IAM Identity Center. IAM is free.

The founder runs these steps; an agent only prepares them.

1. **Name the people** with the same ids they will sign under: `knowledge_signer_people = ["jan", "kevin"]`. This is an INFRA plan (users, roles and
   their policies; no task definition or service), reviewed and applied as in [staging-release.md](staging-release.md). The roles' ARNs are in
   `terraform output knowledge_signer_person_role_arns`.
2. **First console password, by hand.** In the IAM console, for each user: enable console access with a custom password that must be changed at the
   first sign-in, and hand it to that person in person. It is never written to the repository, chat or email.
3. **Each person, in their first session:** change the password, assign a virtual MFA device to their own user, then create their own access key.
4. **Each person's CLI profile** takes on the signing role with MFA (the source profile holds their own access key):
   ```ini
   [profile <id>-signer]
   role_arn       = <their signing role ARN>
   source_profile = <id>-user
   mfa_serial     = <their MFA device ARN>
   duration_seconds = 3600
   ```
   `aws sts get-caller-identity --profile <id>-signer` asks for the MFA code and shows the signing role.

**The keys themselves are the next step, in two plans.** Once each person can take on their signing role, name the signers in
`knowledge_signers` with those roles' ARNs: an INFRA plan creates the keys and leaves the API task alone, and then the one-flag release mode
`SIGNER-KEYS-ON` turns on `knowledge_signer_keys_on_api` so the API receives `KNOWLEDGE_SIGNER_KEYS` (steps below). An IMAGE release cannot do
the second step: the switch would also change the API task definition in its MIGRATE plan, which the release check refuses.

## Steps

1. **Name the signers** in the environment's variables. Use two different people, each with their own IAM role or user:
   ```hcl
   knowledge_signers = {
     "signer-one" = "arn:aws:iam::<account>:role/<first signer's role>"
     "signer-two" = "arn:aws:iam::<account>:role/<second signer's role>"
   }
   ```
   The plan refuses fewer than two signers, more than twenty, and one principal for two signers.
   **Each id is that signer's handle**, the short name they sign reviews under, and it is the same everywhere: here, in `KNOWLEDGE_SIGNER_KEYS`, and as `--key-id` when they sign. A file whose signatures use any other id is refused before release.
2. **Review the plan:** an INFRA plan with two keys and two aliases, and no task definition or service change (`knowledge_signer_keys_on_api` stays off). Then apply, as for any change in [deployment.md](deployment.md) and [staging-release.md](staging-release.md).
3. **Look up the key ARNs** with `terraform output knowledge_signer_key_arns`. Each signer uses only their own. The keys can sign from now on (for example a clinical release review); the API does not yet accept signed real files.
4. **Give the API the public keys** with the one-flag release mode ([staging-release.md](staging-release.md), step 6a), on the running image:
   `release.sh plan SIGNER-KEYS-ON COMMIT OPERATION_ID`, read it, `release.sh apply SIGNER-KEYS-ON COMMIT SHA256 OPERATION_ID`, then `release.sh verify SIGNER-KEYS-ON COMMIT OPERATION_ID`.
   COMMIT is the release now running, and it must contain the keys' Terraform: the mode refuses to plan until that release's IMAGE apply finished,
   its migrations are complete and the running image has a verification record (a signature, or a break-glass record with a written reason).
   It writes only `knowledge_signer_keys_on_api = true` into a copy of `current.tfvars`, and the plan may replace only the API task definition,
   adding `KNOWLEDGE_SIGNER_KEYS` with exactly one public key per signer `knowledge_signers` names; Terraform refuses the switch while no signer is named.
   `release.sh verify` then compares each signer's key in the running task with the public key KMS holds for it. `SIGNER-KEYS-OFF` takes the keys away
   again and waits for nothing; from then on the API refuses every signed real file.
5. **To sign a file**, each signer runs this with their own AWS credentials, from `apps/backend` after `pnpm build`:
   `pnpm --filter @telesphoros/backend knowledge:sign -- <file> --key-id <their id> --kms-key <their ARN>`
   Then they add the printed entry to the file's `review.signatures`. The command checks the signature against the key's public key before printing anything, and writes nothing itself.
6. **Check before release:** `knowledge:verify --production`, with the same `KNOWLEDGE_SIGNER_KEYS` the task has, must pass.

## ML-DSA-65 keys (post-quantum)

Slice B of the [post-quantum plan](../design/plans/post-quantum-readiness.md): each signer gets a second key, ML-DSA-65, beside the P-256 one. The
Terraform is merged with `knowledge_signer_ml_dsa` off, so it changes nothing until the founder turns it on. **Turning it on is a staging change:
before planning it, run `scripts/staging/staging-status.sh`, and quote its table in the plan** ([environments.md](environments.md#checking-it-again-read-only)).

What changes once it is on:
- **The release clinical review moves to format 2** as soon as Kevin's ML-DSA key exists: `clinical-review.mjs` finds the alias and from then on
  refuses a format 1 record ([staging-release.md](staging-release.md)). Tell Kevin before the INFRA apply (decision D4).
- **Every signer must sign with both keys** once the API has both public keys: a file with only the P-256 signature of a signer who has both keys is
  refused (decision D3). Re-sign any real reviewed file that is already signed before the API gets the ML-DSA keys.
- **Cost:** about $1 more per signer per month.
- **Size:** each ML-DSA public key adds about 2.7 KB to the API task's `KNOWLEDGE_SIGNER_KEYS`. With the two signers named today that is about 6 KB;
  ECS refuses a task definition over 64 KiB, so twenty signers with both keys would not fit.

Steps, all founder-run; an agent only prepares them:
1. **Is the API already carrying signer keys?** Read `knowledge_signer_keys_on_api` in `current.tfvars` (the `staging-status.sh` table also shows it).
   If it is `true`, run `SIGNER-KEYS-OFF` first (step 4 above): with the keys on the API, the INFRA plan below would also change the API task,
   which the release check refuses. From then until step 4 below, the API refuses every signed real file.
2. **Turn it on:** add `knowledge_signer_ml_dsa = true` to the variables. The plan refuses it while no signer is named.
3. **Review the INFRA plan:** one `ML_DSA_65` key and one `-ml-dsa` alias per signer, and nothing else (no task definition or service). Apply it.
   Each new key's alias is `alias/telesphoros-staging-knowledge-signer-<id>-ml-dsa`. Terraform has no output for these keys, so merging
   the code changed no output; `release.sh verify` and the clinical review find them by alias.
4. **Give the API both public keys:** `SIGNER-KEYS-ON`, as in step 4 above. `KNOWLEDGE_SIGNER_KEYS` then holds, per signer,
   `{ "ecdsa-p256-sha256": <PEM>, "ml-dsa-65": <PEM> }`, and `release.sh verify` compares both with what KMS holds.
5. **Sign with both:** each signer runs `knowledge:sign` twice, once with `--kms-key` set to their P-256 ARN and once to their ML-DSA alias,
   and adds both entries. The command
   reads the key's spec and signs with `ML_DSA_SHAKE_256` for the ML-DSA key.

To turn it off again: `SIGNER-KEYS-OFF`, then `knowledge_signer_ml_dsa = false` in an INFRA plan. That schedules the ML-DSA keys for deletion, and
with Kevin's alias gone the clinical review accepts format 1 again.

## Rotation and loss

KMS cannot rotate an asymmetric key, and a signer keeps their id because it is their handle. To rotate a signer's key, or at once if a key may be misused:

1. Plan and apply a replacement of that signer's key only (`-replace='aws_kms_key.knowledge_signer["<id>"]'`, or `aws_kms_key.knowledge_signer_ml_dsa["<id>"]` for the ML-DSA key), as for any change in [deployment.md](deployment.md). The old key is scheduled for deletion, and the API gets the new public key under the same id.
2. From then on, every file that signer signed fails to load until it is signed again, which is the intended effect.
3. Re-sign those files with the new key (step 5) and release them.
