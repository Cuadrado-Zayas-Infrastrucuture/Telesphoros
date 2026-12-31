# V28.1 patient workspace, EHR identity and medication reconciliation

Date: 2026-12-31

The patient page groups the current name, synthetic code, date of birth, exact age and sex above the chart. Wide charts have a side navigation column. Narrow charts keep the same tabs in a row. Shortcuts open the existing sections for the signed-in role. **Check medicine** goes to the existing read-only genomic check when the profile is available and identity is known.

Medications remains the default. History keeps both List and Visual. Existing links, open forms, earlier demographics, exports, identity holds and synthetic-use warnings remain available. The [language inventory](../design/spanish/ls3-patient.md) records the new English labels for review. These navigation changes preserve existing access rules.

## Medication review

Search current medications by name or filter by review status. The medication list and finding appear together on desktop. On smaller screens, **All medications** returns focus to the selected row. The review shows the recorded gene finding and quotes available guideline wording. Detailed evidence and the existing decision link remain available.

**Review next** moves through pending medications in the filtered list and wraps to the first. Viewing a medication leaves it pending. A recommendation needs a matching current evaluation, an active basis and a verified history with no current decision. An unreadable history cannot establish that a decision is missing. A drug with both a recommendation and a held result remains in the hold filter. Readers without access to decision history can filter by guidance instead.

Search and selection stay in the chart component. Nothing is added to the address or saved by navigation. Only the existing decision form can record a decision. The interface wording remains subject to clinical review.

## Prescribing review

From a medication, **Compare alternatives** opens its confirmed findings alongside the available drugs in the same curated classes. The clinician chooses which option to inspect. Already listed medications stay in the existing class matrix. Without a matching alternative, **Prescribing checklist** opens the same review. Evidence for a comparison drug is read-only.

Four advisory prompts cover indication, genetic evidence, medication history and monitoring. They use the current medication, selected alternative, medication count and available gene findings. Missing evidence stays visible. The clinician must check allergies, organ function and other history separately. The checklist records no clinical decision and never gates or authorizes recording. Its answers clear on a change of option, exit, patient change or profile refresh.

The existing result link still opens the original decision workflow. Multiple recommendations retain their separate actions. Identity holds, access restrictions, stale-result checks and linked follow-up are unchanged. The prescribing review sends no prescription. Wording is pending clinical review.

## EHR-first patient intake

Clinicians can choose **Import from EHR** on Patients or continue with manual entry. The import reads a synthetic FHIR R4 collection locally, with one Patient and up to 30 MedicationRequest entries. A downloadable sample shows the accepted subset. Files are limited to 512 KiB. The synthetic tag is a format requirement and cannot guarantee de-identification. Use synthetic data only. The SMART pilot remains isolated in integration testing.

**Identity.** From Patients, choose **Import from EHR** and load a tagged synthetic collection. Telesphoros checks the source for a saved chart before offering a local code search. Review the name and date of birth, then confirm. A new chart, encrypted demographics and source link commit together. Returning clinicians see the saved chart across sessions. A conflicting identity or failed lookup stops the import. Different source identifiers can represent the same person and require human reconciliation.

**Medication review.** Confirm current use with the patient. One transaction records the selected supported active ingredients and their ledger events. Stopped medications, uncertain codes, duplicates and changed records require review. Retrying an interrupted save sends the same selection and request ID. The medication history identifies the EHR import and export time. The import excludes doses, directions and prescribing actions.

**Operations.** See [source matching and rollback](../ops/patient-identifiers.md#synthetic-ehr-intake). Migration 0087 and the updated verifier must be in place before the first import. Only local synthetic fixtures were used. Wording is pending clinical review.
