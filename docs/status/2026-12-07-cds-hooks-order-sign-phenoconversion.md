# CDS Hooks 2.0 order-sign and active-medication phenoconversion notices (EHR Slice E3)

Date: 2026-12-07

Extended the pure CDS Hooks 2.0 PGx adapter in `packages/fhir-utils` (`src/fhir/cds-hooks-order-select.ts`) to support `order-sign` hooks and deterministic, non-inferential phenoconversion notices:

- Published `CDS_HOOKS_ORDER_SIGN_SERVICE` (`hook: "order-sign"`, `id: "telesphoros-pgx-order-sign"`) with `patient`, active `conditions`, and active `medications` (`MedicationRequest?patient={{context.patientId}}&status=active`) prefetch templates.
- Added `parseCdsHooksOrderSignRequest`: evaluates all `MedicationRequest` entries in `context.draftOrders`, enforces exact `Patient/{patientId}` subject alignment across `draftOrders`, `prefetch.conditions`, and `prefetch.medications` (refusing cross-patient entries with `patient-mismatch`), and extracts active concomitant RxNorm codes (`activeMedicationRxcuis`), ignoring stopped/cancelled/inactive medications.
- Extended `buildCdsHooksOrderSelectResponse` (and exported `buildCdsHooksOrderSignResponse`) with optional `geneModifiers` (`CdsGeneModifierInput[]`): appends deterministic phenoconversion notices when active concomitant medications match strong/moderate inhibitors or inducers for a card's genes and upgrades `info` cards to `warning`, without ever altering or guessing the genetic phenotype or recommendation wording.
- Added regression tests in `packages/fhir-utils/test/cds-hooks-order-sign.test.ts`.

No production `apps/backend` routes, database migrations, or `knowledge/cpic/` files changed; all tests use synthetic fixtures only.
