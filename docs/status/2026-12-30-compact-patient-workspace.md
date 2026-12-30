# Compact patient identity and navigation

Date: 2026-12-30

The patient page groups the current name, synthetic code, date of birth, exact age and sex above the chart. Wide charts have a side navigation column. Narrow charts keep the same tabs in a row. Shortcuts open the existing sections for the signed-in role. **Check medicine** goes to the existing read-only genomic check when the profile is available and identity is known.

Medications remains the default. History keeps both List and Visual. Existing links, open forms, earlier demographics, exports, identity holds and synthetic-use warnings remain available. The [language inventory](../design/spanish/ls3-patient.md) records the new English labels for review. No new clinical logic, permissions, data collection or storage changes.

## Medication review

Search current medications by name or filter by review status. The medication list and finding appear together on desktop. On smaller screens, **All medications** returns focus to the selected row. The review shows the recorded gene finding and quotes available guideline wording. Detailed evidence and the existing decision link remain available.

**Review next** moves through pending medications in the filtered list and wraps to the first. Viewing a medication leaves it pending. A recommendation needs a matching current evaluation, an active basis and a verified history with no current decision. An unreadable history cannot establish that a decision is missing. A drug with both a recommendation and a held result remains in the hold filter. Readers without access to decision history can filter by guidance instead.

Search and selection stay in the chart component. Nothing is added to the address or saved by navigation. Only the existing decision form can record a decision. The interface wording remains subject to clinical review.

## Prescribing review

From a medication, **Compare alternatives** opens its confirmed findings alongside the available drugs in the same curated classes. The clinician chooses which option to inspect. Already listed medications stay in the existing class matrix. Without a matching alternative, **Prescribing checklist** opens the same review. Evidence for a comparison drug is read-only.

Four advisory prompts cover indication, genetic evidence, medication history and monitoring. They use the current medication, selected alternative, medication count and available gene findings. Missing evidence stays visible. The clinician must check allergies, organ function and other history separately. The checklist records no clinical decision and never gates or authorizes recording. Its answers clear on a change of option, exit, patient change or profile refresh.

The existing result link still opens the original decision workflow. Multiple recommendations retain their separate actions. Identity holds, access restrictions, stale-result checks and linked follow-up are unchanged. There is no prescribing transmission or EHR integration in this change. Wording is pending clinical review.

## EHR-first patient intake

Clinicians can choose **Import from EHR** on Patients or continue with manual entry. The import reads a synthetic FHIR R4 collection locally, with one Patient and up to 30 MedicationRequest entries. A downloadable sample shows the accepted subset. Files are limited to 512 KiB. The synthetic tag is a format requirement and cannot guarantee de-identification. Use synthetic data only. The SMART pilot remains isolated in integration testing.

Check the local chart code, compare names and birth date, then explicitly confirm an existing chart or create a new one. Ambiguous results, missing demographics on a match, merged charts and conflicting identities stop the import. This lookup cannot detect a duplicate under another code. There is no persistent EHR link, automatic merge or EHR write-back.

Confirm current use for each medication. Only verified active orders with a matching RxNorm code and name can be selected. Ambiguous orders and ingredients already present or stopped in the chart stay out of the import. The existing API records clinician-entered active ingredients without dose or schedule. Each save rechecks identity and current medications and uses its own retry identifier. Earlier saves can succeed independently. Concurrent changes between checks and writes still require server-side reconciliation before live use.
