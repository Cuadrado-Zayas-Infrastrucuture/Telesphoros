# Tasks: PGx Ontology Schema 1.4 & Zone K Postgres Projection

- [x] T001 Create Spec 054 documentation (`spec.md`, `plan.md`, `tasks.md`)
- [x] T002 Implement CNV copy-number diplotype helpers in `packages/cpic-schema/src/diplotype.ts`
- [x] T003 Implement Schema `1.4` types, methods, and validation in `packages/cpic-schema/src/knowledge.ts` and `evaluation.ts`
- [x] T004 Add comprehensive `cpic-schema` unit tests for `1.4` and backward compatibility of `1.2`/`1.3`
- [x] T005 Update `knowledge-loader.ts`, `knowledge-set.ts`, `phenotype-engine.ts`, and `recommendation-engine.ts` for `1.4`
- [x] T006 Add migration `0078_knowledge_zone_k_projection.{up,down}.sql` and update `append-only-tables.ts`, `schema-acceptance.ts`, and `ledger-catalog.pg-spec.ts`
- [x] T007 Implement `zone-k-projector.ts` and PostgreSQL 16 integration test `zone-k-projection.pg-spec.ts`
- [x] T008 Add status fragment `docs/status/2026-11-30-pgx-ontology-schema-1-4.md` and run all verification gates
