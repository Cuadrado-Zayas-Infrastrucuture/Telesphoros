# EHR Slice E5: opt-in `patient-view` LCD gatekeeper in `smart-pilot`

Date: 2026-12-07

## Summary
- Wired `CDS_HOOKS_PATIENT_VIEW_SERVICE` (`telesphoros-pgx-patient-view`), `parseCdsHooksPatientViewRequest`, and `buildCdsHooksPatientViewResponse` (from `@telesphoros/fhir-utils`, merged in PR #609) into `packages/smart-pilot/src/cds-hooks-router.ts`.
- Opt-in via `resolvePatientView` on `CdsHooksRouterOptions`: omitted by default (`404 unknown_cds_service` and not advertised), and advertised on `GET /cds-services` alongside `order-select` and `order-sign` when configured.
- Enforces `422 patient_mismatch` on cross-patient `prefetch.patient`/`conditions`/`medications`, `400 invalid_cds_request` on malformed payloads, and `503 cds_guidance_unavailable` on upstream resolver failure.
- Added synthetic end-to-end HTTP tests in `packages/smart-pilot/test/cds-hooks.test.js` covering opt-in discovery, LCD gatekeeper `info` card + `ServiceRequest` suggestion, already-tested suppression (`{ cards: [] }`), and cross-patient `422` refusal.
