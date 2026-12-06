# Zone K ontology lookup by exact RxCUI and indicationSystem (Ontology Slice S2)

Date: 2026-12-06

Added deterministic EHR terminology lookup parameters to `GET /api/v1/pgx-ontology/lookup` (`PgxOntologyService.lookup`):

- Extended `pgxOntologyLookupQuerySchema` (`apps/backend/src/pgx-ontology/pgx-ontology.schemas.ts`) with `rxcui` (validated with canonical `isRxcuiForm` from `@telesphoros/cpic-schema`, accepting real numeric RxNorm IDs and `syn-rxcui-*` test keys only) and `indicationSystem` (`snomed` | `icd10`).
- Updated `PgxOntologyService.lookup` (`apps/backend/src/pgx-ontology/pgx-ontology.service.ts`) to match guidelines, therapeutic classes, genes, and gene modifiers strictly by exact `rxcui` (no fuzzy fallback) and enforce exact `context.indication.system` matching so SNOMED and ICD-10 codes cannot cross code systems.
- Added unit and HTTP contract regression tests in `apps/backend/src/pgx-ontology/pgx-ontology.service.spec.ts` and `apps/backend/test/pgx-ontology.e2e-spec.ts`.

`knowledge/cpic/` remains empty pending clinical sign-off; all tests use synthetic fixtures only.
