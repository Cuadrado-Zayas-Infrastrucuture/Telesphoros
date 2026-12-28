# Zone K Schema 1.5, modifier-set ordering, snapshot cache, and `withCatalog` hardening

Date: 2026-12-28

Branch: `fix/zone-k-db-hardening` · Migration: `0086_zone_k_schema15_and_modifier_sets` (`compat: breaking`)

## What changed

- **Zone K Schema 1.5 support (`0086`, `zone-k-projector.ts`, `pgx-ontology.repository.ts`, `pgx-ontology.service.ts`):** Extended `knowledge_sets`, `knowledge_genes`, and `knowledge_guidelines` `schema_version` CHECK constraints to allow `'1.5'`, added nullable `when_predicates jsonb` on `knowledge_recommendation_cells` (preserving `whenPredicates` on cells while keeping `recommendation_text` and `implication` strictly `NULL` unless `verified`), and updated `highestSchemaVersion()` to recognize `'1.5'`.
- **Deterministic active modifier-set ordering (`0086`, `zone-k-projector.ts`, `pgx-ontology.repository.ts`):** Added read-only parent table `knowledge_modifier_sets (id, projected_at)` with `ON DELETE RESTRICT` FK from `knowledge_gene_modifiers` and `projected_at DESC, id DESC` index (plus matching index on `knowledge_sets`), replacing the prior `ORDER BY modifier_set_id DESC` SHA-256 ordering bug.
- **Zone K query & cache hardening (`pgx-ontology.repository.ts`):** Scoped the `knowledge_alleles` count subquery by `WHERE knowledge_set_id = $1` and cached the immutable `PgxOntologyZoneKSnapshot` keyed by a single lightweight active-head lookup `(knowledge_set_id, modifier_set_id)`.
- **`Database.withCatalog()` resilience (`database.ts`):** Mapped pool connection failure to `AppException.databaseBusy()` (503 with `Retry-After`, no DB leakage) and marked broken sockets `discard = true` when `ROLLBACK` fails.
- **Catalog registries & tests:** Updated `append-only-tables.ts`, `schema-acceptance.ts`, `tenant-capability.pg-spec.ts`, and `zone-k-projection.pg-spec.ts`; added unit specs in `pgx-ontology.repository.spec.ts`, `zone-k-projector.spec.ts`, and `pool-unavailable.spec.ts`.
