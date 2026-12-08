# Wire Optional patient-view LCD Gatekeeper Runtime Loader in smart-pilot (EHR Slice E5b)

Date: 2026-12-08

## Summary

Wired optional `openemr/.runtime/cds-patient-view.json` loading into `packages/smart-pilot/src/pilot-app.ts` and `packages/smart-pilot/src/start.ts` so the standalone synthetic OpenEMR pilot harness can serve `order-select`, `order-sign`, and `patient-view` together.

- **Runtime Loader (`packages/smart-pilot/src/pilot-app.ts`, `start.ts`):** Added `loadOptionalPatientViewResolver(root)` enforcing `0o077` private-file permissions and strict `mode: 'synthetic-lcd-gatekeeper'` validation, and threaded `patientViewResolver` into `createPilotApp` → `createCdsHooksRouter`.
- **Tests (`packages/smart-pilot/test/cds-start-wiring.test.js`):** Added coverage for absent config (`undefined`), `0o644` permission refusal, `0o600` loading, discovery advertisement, and end-to-end `POST /cds-services/telesphoros-pgx-patient-view` `ServiceRequest` suggestion emission.
