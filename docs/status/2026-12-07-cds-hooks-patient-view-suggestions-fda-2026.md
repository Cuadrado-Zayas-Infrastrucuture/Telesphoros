# CDS Hooks 2.0 patient-view, Multi-Option Replacement Suggestions & FDA 2026 Criterion 4 Basis

Date: 2026-12-07

## Summary

Hardened `@telesphoros/fhir-utils` CDS Hooks 2.0 adapters for FDA 2026 Non-Device CDS compliance (21st Century Cures Act § 3060) and added the `patient-view` Pre-Test Medical Necessity LCD Gatekeeper.

- **FDA 2026 Criterion 3 & 4 (`packages/fhir-utils/src/fhir/cds-hooks-order-select.ts`):** Extended `CdsPgxGuidanceInput` and `CdsHooksCard` with optional `reviewBasis` (diplotype, phenotype, assay method, reference certainty, ontology/ACM provenance hashes, clinical exclusions), non-directive multi-option replacement `suggestions[]` (`selectionBehavior: 'at-most-one'`, `isRecommended: false`, `delete` + `create` draft FHIR `MedicationRequest` actions), and `overrideReasons[]`. Held/abstained results never emit replacement suggestions.
- **Pre-Test Medical Necessity Gatekeeper (`packages/fhir-utils/src/fhir/cds-hooks-patient-view.ts`):** Added `CDS_HOOKS_PATIENT_VIEW_SERVICE`, fail-closed `parseCdsHooksPatientViewRequest` (enforcing exact `Patient/{patientId}` subject alignment), and `buildCdsHooksPatientViewResponse` matching active ICD-10-CM prefixes and active RxNorm medications against `CdsPreTestLcdRule[]` to emit 1-click draft FHIR `ServiceRequest` suggestions only when required genes are untested.
- **Synthetic Verification (`packages/fhir-utils/test/cds-hooks-patient-view-and-suggestions.test.ts`):** Added 6 unit tests covering multi-option clopidogrel replacement (`prasugrel` / `ticagrelor`), fail-closed hold suppression, cross-patient prefetch rejection, LCD match/CPT/attestation rendering, duplicate-test suppression, and non-qualifying ICD-10 silence.
