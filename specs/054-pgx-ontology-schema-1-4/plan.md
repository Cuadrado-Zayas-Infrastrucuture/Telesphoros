# Implementation Plan: PGx Ontology Schema 1.4 & Zone K Postgres Projection

**Branch**: `feat/054-pgx-ontology-schema-1-4` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

## Summary

Extend `@telesphoros/cpic-schema` to schema `1.4`, update the backend loader and deterministic engines to evaluate context-scoped guidelines, CNV activity scores, carrier status, and quantitative enzyme activity, and add migration `0078_knowledge_zone_k_projection.{up,down}.sql` plus a relational Zone K projector service and synthetic fixtures/tests.

## Technical Context

- **Monorepo**: `pnpm@10.28.0`, Node `22.23.5`, TypeScript 6, Zod v4, NestJS 12, PostgreSQL 16, Jest 30 / Vitest 5.
- **Invariants**:
  - `1.2` and `1.3` JSON parsing and SHA-256 canonical hashes must remain identical.
  - Real `knowledge/cpic/` stays empty; all test fixtures use `synthetic: true` and `syn-` identifiers.
  - `0078` is `-- compat: expand`, creates global tables (no `tenant_id`), registers in `append-only-tables.ts` and `test/helpers/schema-acceptance.ts`.
  - No edits to `apps/frontend/`, `apps/ai-service/` model gate, or `packages/fhir-utils/`.

## File Touchpoints

| Area | Files | Change |
| --- | --- | --- |
| Spec Kit | `specs/054-pgx-ontology-schema-1-4/{spec,plan,tasks}.md` | Feature specification, plan, and task list |
| Schema package | `packages/cpic-schema/src/{diplotype,knowledge,evaluation,cpic-schema.test}.ts` | `1.4` schema fields/methods, CNV diplotype parser, `carrier` & `activity` inputs, context options |
| Knowledge & engines | `apps/backend/src/services/knowledge/{knowledge-loader,knowledge-set,coverage-diff,zone-k-projector}.ts` + `phenotype-engine/phenotype-engine.ts` + `recommendation-engine/recommendation-engine.ts` | Context uniqueness/matching, CNV/carrier/activity resolution, Zone K SQL projector |
| Database & guards | `apps/backend/migrations/0078_knowledge_zone_k_projection.{up,down}.sql`, `apps/backend/src/db/append-only-tables.ts`, `apps/backend/test/helpers/schema-acceptance.ts`, `apps/backend/test/db/ledger-catalog.pg-spec.ts` | Zone K tables, read-only `telesphoros_app`/`telesphoros_worker` grants, catalog & acceptance invariants |
| Tests & status | `apps/backend/src/services/**/**.spec.ts`, `apps/backend/test/db/zone-k-projection.pg-spec.ts`, `docs/status/2026-11-30-pgx-ontology-schema-1-4.md` | Unit + PostgreSQL 16 tests + status fragment |
