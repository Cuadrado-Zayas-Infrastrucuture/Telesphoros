# Synthetic stored-evaluation + Zone K CDS Hooks resolver (EHR Slice E2)

Date: 2026-12-07

Added `createStoredCdsGuidanceResolver` in `packages/smart-pilot/src/cds-stored-resolver.ts` to connect `createCdsHooksRouter` (`POST /cds-services/telesphoros-pgx-order-select`) to the Telesphoros API's stored `EvaluationDto` (`GET /api/v1/evaluations/:id`) and Zone K ontology lookup (`GET /api/v1/pgx-ontology/lookup?rxcui=...`):

- Enforces the same isolated loopback, `NODE_ENV !== 'production'`, `/me` + JWT principal/tenant/role pinning, and post-read expiry checks as `stored-pgx.ts`.
- Uses explicit `(ehrPatientId -> patientId, evaluationId)` bindings (never fuzzy-matching patients; unbound EHR patients stay silent `{ cards: [] }`).
- Maps canonical `evaluation.geneStates` against Zone K guidelines for each ordered RxCUI, failing closed with explicit `held` cards (zero leaked wording) on unverified/disputed Zone K cells, disputed/unverified/non-current evaluations, or unresolved genes.
- Added end-to-end synthetic HTTP tests in `packages/smart-pilot/test/cds-stored-resolver.test.js`.

No production `apps/backend` routes, database migrations, or `knowledge/cpic/` files changed; all tests use synthetic fixtures only.
