# Plan 057: Backend Lab Orders & Structured Result Ingestion Hub

1. Add migration `0080_pgx_lab_orders_and_manifests.{up,down}.sql` (`-- compat: expand`) for `assay_manifests`, `pgx_lab_orders`, and `pgx_ingestion_receipts`.
2. Update `append-only-tables.ts`, `schema-acceptance.ts`, `ledger-catalog.pg-spec.ts`, and `tenant-capability.pg-spec.ts`.
3. Add `@telesphoros/fhir-utils` dependency to `apps/backend/package.json` and update `infrastructure/docker/api.Dockerfile`.
4. Implement `apps/backend/src/lab-orders/` (schemas, memory + postgres repositories, service, controller, module, unit tests) and register in `StorageModule` and `AppModule`.
5. Add `docs/status/2026-12-01-pgx-lab-orders-ingestion.md` and run full local verification including PostgreSQL 16 migration/catalog/capability suites.
