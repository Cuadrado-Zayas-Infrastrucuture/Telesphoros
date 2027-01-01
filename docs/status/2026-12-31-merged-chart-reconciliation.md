# Merged chart medications and EHR link review

Date: 2026-12-31

The Medications tab shows a separate read-only list for medications recorded on other charts in the same active merge group. Each row links to the chart that owns it. The browser checks that all owners resolve to the same surviving chart. Refresh the list or reopen the tab after a merge or unmerge.

The optional `scope=group` medication query returns current versions only. Standard reads, version history, edits, clinical guidance, follow-ups and exports retain their existing scope. The server checks selected ingredients across the group under the ledger lock before committing a batch. Conflicts roll back the entire import.

A clinician can [review a saved EHR link](../ops/patient-identifiers.md#when-the-saved-ehr-link-leads-to-a-merged-chart) after a merge. Both identities must agree with the file. Replacing the link requires explicit confirmation. The original link remains as withdrawn history. No records are moved and no decisions are recorded.

The genomic profile and SBAR summary identify the open chart when it has no active medications. Medications on a merged chart can still be active.

Synthetic data only. No migration, SMART pilot change or deployment. Wording awaits clinical review.
