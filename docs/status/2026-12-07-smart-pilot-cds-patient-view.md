# Wire Optional CDS Hooks 2.0 patient-view LCD Gatekeeper in smart-pilot (EHR Slice E5)

Date: 2026-12-07

## Summary

Wired the merged `CDS_HOOKS_PATIENT_VIEW_SERVICE`, `parseCdsHooksPatientViewRequest`, and `buildCdsHooksPatientViewResponse` from `@telesphoros/fhir-utils` into the isolated loopback `packages/smart-pilot` CDS Hooks 2.0 router behind an optional `resolvePatientView` callback.

- **Router (`packages/smart-pilot/src/cds-hooks-router.ts`):** Added optional `resolvePatientView?: CdsPatientViewResolver` to `CdsHooksRouterOptions`. When provided, `GET /cds-services` advertises `telesphoros-pgx-patient-view` alongside `order-select` and `order-sign`, and `POST /cds-services/telesphoros-pgx-patient-view` enforces exact `Patient/{patientId}` alignment (`422 patient_mismatch`), strict JSON parsing (`400`), and fail-closed `503` handling without leaking internal errors. When omitted, existing behavior is preserved (`404`).
- **Tests (`packages/smart-pilot/test/cds-hooks.test.js`):** Added loopback supertest coverage verifying discovery advertisement, 1-click draft FHIR `ServiceRequest` suggestion emission for untested LCD-eligible patients, silent suppression for already-tested patients, and `422 patient_mismatch` refusal on cross-patient prefetch.
