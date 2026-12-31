# EHR identity and medication reconciliation

Date: 2026-12-31

V28.1 supersedes the file-only matching and sequential saves in [the initial intake](2026-12-30-compact-patient-workspace.md#ehr-first-patient-intake). Clinicians can still enter a patient manually. The SMART pilot stays in its separate integration harness. No live connection, write-back or clinical approval.

**Identity.** From Patients, choose **Import from EHR** and load a tagged synthetic collection. Telesphoros checks the source for a saved chart before offering a local code search. Review the name and date of birth, then confirm. A new chart, encrypted demographics and source link commit together. Returning clinicians see the saved chart across sessions. A conflicting identity or failed lookup stops the import. Different source identifiers can represent the same person and require human reconciliation.

**Medication review.** Confirm current use with the patient. One transaction records the selected supported active ingredients and their ledger events. Stopped medications, uncertain codes, duplicates and changed records require review. Retrying an interrupted save sends the same selection and request ID. The medication history identifies the EHR import and export time. The import excludes doses, directions and prescribing actions.

**Operations.** See [source matching and rollback](../ops/patient-identifiers.md#synthetic-ehr-intake). Migration 0087 and the updated verifier must be in place before the first import. Only local synthetic fixtures were used. Wording is pending clinical review.
