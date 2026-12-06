# Pure CDS Hooks 2.0 order-select PGx adapter (EHR Slice E1a)

Date: 2026-12-06

Added a pure, zero-network, deterministic CDS Hooks 2.0 `order-select` PGx adapter in `packages/fhir-utils` (`src/fhir/cds-hooks-order-select.ts`):

- Published `CDS_HOOKS_ORDER_SELECT_SERVICE` discovery descriptor (`hook: "order-select"`, `id: "telesphoros-pgx-order-select"`, with `patient` and active `conditions` prefetch templates).
- Added `parseCdsHooksOrderSelectRequest`: strictly validates CDS Hooks `order-select` payloads, enforces exact `Patient/{patientId}` subject matching across `draftOrders` and `prefetch` (refusing cross-patient references with `patient-mismatch`), extracts exact RxNorm (`http://www.nlm.nih.gov/research/umls/rxnorm`) or synthetic `syn-rxcui-*` codes without free-text guessing, extracts active SNOMED/ICD-10 indications, and derives `adult`/`pediatric` population deterministically from `birthDate` + explicit `asOfDate`.
- Added `buildCdsHooksOrderSelectResponse`: returns `{ cards: [] }` when no selected order's RxCUI matches a PGx guideline (zero alert fatigue), disambiguates context-scoped guidelines (e.g., PCI SNOMED `415070008` vs. Stroke ICD-10 `I63`), fails closed with explicit hold cards (never leaking recommendation text or implication on `held`/`disputed`/`knowledge-gap` results), and attaches an optional `type: "smart"` deep link and non-clinical-use disclosure.
- Added unit tests in `packages/fhir-utils/test/cds-hooks-order-select.test.ts`.

No production backend routes, database migrations, or `knowledge/cpic/` files changed; all tests use synthetic fixtures only.
