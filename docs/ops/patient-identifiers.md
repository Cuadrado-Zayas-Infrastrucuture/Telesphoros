# Patient identifiers and the report link (operator notes)

Added by M2.1b. A clinic can attach to a patient the identifiers it already uses (for example a medical record number); a second person can then verify a
report's patient by matching the number printed on the report. Design and the reasoning: [the M2.1b design note](../design/plans/m2-1b-identifiers-and-patient-link.md).
Synthetic data only; nothing here has been applied in AWS.

## What is stored, and what is not

- **Never the number.** The application receives the value once, normalizes it (Unicode NFKC, trimmed, white space collapsed, upper case; **no
  punctuation removed**), and stores `HMAC-SHA-256(orgKey, system + 0x00 + value)`. No response, log line, security event or ledger record carries the value
  or the digest; a test scans every table of the database for it.
- **One key per organization, derived, not stored.** `orgKey = HKDF-SHA-256(master, salt "telesphoros/patient-identifier/v1", info "org:" + tenantId)`. The
  same number in two organizations (or two systems) is two different stored values; nothing can be matched across organizations. Onboarding a clinic creates
  no secret.
- **One master secret**, `IDENTIFIER_DIGEST_KEY` (64 hex characters, `openssl rand -hex 32`), in the Secrets Manager secret `.../api/identifier-digest-key`
  ([api-hosting.md](api-hosting.md)). The service refuses to start in production without it. Development and tests use a fixed, non-secret key.

## Key custody

| Question                                  | Answer                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who holds the master?                     | The Secrets Manager secret, readable by the service's execution role only; never in Terraform state, a log or a repository. Set it once by hand before the first service start                                                                                                      |
| Why is a leaked table not enough?         | A record number has little entropy; with the key an attacker could test guesses. Without it the digests cannot be matched. The digest is therefore protected like patient data (row-level security, never returned, never logged)                                                   |
| Can the master be rotated?                | **Not casually.** Raw numbers are not kept, so replacing the master makes every stored identifier unmatchable until it is entered again. Each row carries `key_version` (1 today) for the day this is needed                                                                        |
| Rotation procedure (not built yet)        | Add the new master as version 2 beside version 1 in the task environment; match under every configured version and register new identifiers under the newest; retire a version only after its identifiers have been re-entered. Until then, treat the master as a long-lived secret |
| What if it is lost?                       | Every identifier stops matching. Nothing else breaks: a verifier uses the weaker `person-confirmed` method until the identifiers are entered again under a new master                                                                                                               |
| What if it leaks together with the table? | Treat as an incident for the organizations in that table: replace the master and have clinics re-enter identifiers. Matching has so far confirmed nothing about a person beyond what the clinic already holds                                                                       |

## What an operator can and cannot do

- Nothing here is an operator command: identifiers are registered and withdrawn by clinicians in the application, and link decisions by clinicians and reviewers.
- A withdrawn identifier stays as history and frees its number. A number entered on the wrong patient is withdrawn there and registered on the right one.
- An organization **administrator** (`admin` only) can do none of this: administration is not clinical access ([auth.md](../auth.md#roles)).
- A decision can be seen but never changed: it is a ledger record. A mistaken verification is answered by a later `rejected` decision, which blocks evaluation of that file.

## Synthetic EHR intake

The clinician-only intake accepts the synthetic file subset described in [V28.1](../status/2026-12-31-ehr-reconciliation.md). The browser checks the collection and references locally. Lookup sends only the synthetic marker, endpoint and patient logical ID in the request body. Confirmation sends the selected chart and identifying fields. Medication import sends the confirmed link, identity version, export time, list version and selected orders. Never supply real records. A tag or source name cannot authenticate a file.

- The source is a namespace under `https://synthetic.example/`. The server never contacts that address. The tenant key covers the exact endpoint, resource type and case-sensitive logical ID in a separate digest format. A single active `ehr-r4` identifier links that source patient to one chart per tenant. Withdraw an incorrect link before reconciling again. Withdrawal invalidates pending imports and preserves earlier evidence.
- A confirmed chart persists even if no medication is chosen. A separate transaction checks the current chart, active link, medication list and each selection. The first medication version retains a keyed order digest, source link, batch ID, export time and identity version alongside the clinician and recording time. A source order can be imported only once per tenant. Later corrections use the normal medication history. Source files and raw logical IDs are not stored.
- Use PostgreSQL and the existing medication write switch. Production also requires synthetic assessment mode. Apply migration 0087 and upgrade the verifier before allowing imports. Historical entries keep their original ledger projection. Revert 0087 only before an import. After a committed import, pause medication writes and repair forward to preserve evidence.

### When the saved EHR link leads to a merged chart

Look up the synthetic file again. Confirm the original and surviving chart codes, given name, family name and birth date against the source. If either identity is missing or differs, stop and resolve the discrepancy through the existing chart review process. A merge alone never changes the EHR link.

**Replace link and review medications** withdraws the original identifier and registers a new one on the surviving chart in one transaction. The confirmation names the original link, both chart versions and the specific approved merge decision. A conflict requires another lookup. After an interrupted confirmation, check which chart the lookup returns before proceeding. The link persists even if no medication is imported. An unmerge ends shared medication visibility. It does not reverse a confirmed replacement. Review the saved link after an unmerge and withdraw it if incorrect.

Earlier medications and source order references stay on their original chart. A current active or stopped entry for the same ingredient anywhere in the merged group blocks the import of that ingredient. The server rejects a conflicting submitted batch in full. Review the original entry before retrying. Do not assign a new source order ID to bypass a conflict.

### Reviewing medication orders

Wait for the comparison to finish. **Confirm current use** contains the orders eligible for selection. **Excluded from import** lists the reason for each blocked order. Expand **Chart before import** to check previous entries and their source charts. Select only orders whose current use you have confirmed with the patient. **Add selected** records active ingredients, excluding dose and schedule. Opening the chart does not submit a selection.
