# Pharmacogenomics ontology layer and Zone K projection wiring (MVP Slice 1)
Date: 2026-12-06

Wired the pharmacogenomics (PGx) ontology layer to PostgreSQL Zone K projections and a deterministic clinical lookup API using curated synthetic Schema `1.4` fixtures:

- Added the curated synthetic Schema `1.4` PGx ontology fixture pack (`data/fixtures/knowledge/synthetic-pgx-ontology/`) covering 9 PGx genes (`CYP2C19`, `CYP2D6` with linear `copyNumberSupport`, `HLA-B` with `allele-carrier`, `G6PD` with `quantitative-activity`, `DPYD`, `SLCO1B1`, `TPMT`, `NUDT15`, `CYP2C9`) and 10 guidelines including clinical context disambiguation (`clopidogrel` for PCI vs Stroke) and an `unverified` safety control cell (`omeprazole`).
- Added `Database.withCatalog` in `apps/backend/src/db/database.ts` for read-only transactions over global Zone K catalog tables (`knowledge_*`).
- Added the `knowledge-project` command in `apps/backend/src/db/cli.ts` (`apps/backend/src/services/knowledge/knowledge-project-cli.ts`) to project validated knowledge sets and gene modifiers into PostgreSQL Zone K tables (`migration 0079`).
- Added `PgxOntologyModule` (`GET /api/v1/pgx-ontology` and `GET /api/v1/pgx-ontology/lookup`) merging `ALLOWLISTED_PGX_GENES`, `BUNDLED_THERAPEUTIC_CLASSES`, Zone K PostgreSQL snapshots (or in-memory `KnowledgeSet`), and `GeneModifierSet`, while keeping `recommendation_text` and `implication` redacted (`null`) for `unverified` and `disputed` cells.

`knowledge/cpic/` remains empty pending clinical sign-off; next slices unblock Schema `1.4` assessment pathways and lab operations turnaround tracking.
