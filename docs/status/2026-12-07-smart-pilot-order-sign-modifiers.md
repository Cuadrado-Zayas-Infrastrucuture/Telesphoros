# Synthetic CDS Hooks order-sign endpoint and Zone K phenoconversion wiring (EHR Slice E4b)

Date: 2026-12-07

Extended the isolated synthetic CDS Hooks 2.0 router and stored resolver in `packages/smart-pilot` to expose `order-sign` and attach Zone K phenoconversion modifier notices:

- Updated `createCdsHooksRouter` (`packages/smart-pilot/src/cds-hooks-router.ts`) to advertise both `telesphoros-pgx-order-select` and `telesphoros-pgx-order-sign` on `GET /cds-services`, handle `POST /cds-services/telesphoros-pgx-order-sign` via `parseCdsHooksOrderSignRequest` + `buildCdsHooksOrderSignResponse`, and forward optional `geneModifiers` from `resolveGuidance`.
- Updated `createStoredCdsGuidanceResolver` (`packages/smart-pilot/src/cds-stored-resolver.ts`) to query `GET /api/v1/pgx-ontology/lookup?rxcui=...` for each active concomitant medication in `parsed.activeMedicationRxcuis` and return verified Zone K `geneModifiers` alongside `guidance`.
- Added end-to-end synthetic tests in `packages/smart-pilot/test/cds-hooks.test.js` and `packages/smart-pilot/test/cds-stored-resolver.test.js` proving `order-sign` discovery, Zone K fluoxetine `CYP2D6` phenoconversion notice attachment, and `422 patient_mismatch` refusal on cross-patient active medications.

No production `apps/backend` routes, database migrations, or `knowledge/cpic/` files changed; all tests use synthetic fixtures only.
