# Spec 057: Backend PGx Lab Orders & Direct Structured Result Ingestion Hub

Date: 2026-12-01
Status: In Progress (Synthetic Only — `clinicalUse: "not-approved"`, `actionable: false`)
References: [ADR 0002](../../docs/adr/0002-structured-pgx-report-ingestion.md), [Spec 055](../055-fhir-hl7-pgx-adapters/spec.md)

## 1. Purpose

Connect `@telesphoros/fhir-utils` (Spec 055) into `apps/backend` with PostgreSQL persistence, forced tenant RLS, append-only ingestion receipts, and turnaround-time (TAT) SLA tracking:

- **Migration `0080_pgx_lab_orders_and_manifests.{up,down}.sql`** (`-- compat: expand`):
  - `assay_manifests` — global partner-lab assay manifest catalog (`SELECT`-only for `telesphoros_app` / `telesphoros_worker`).
  - `pgx_lab_orders` — tenant-scoped outbound PGx orders with forced RLS and no-delete/no-truncate triggers.
  - `pgx_ingestion_receipts` — tenant-scoped append-only inbound FHIR/HL7 structured result receipts with forced RLS and `refuse_mutation()` on `UPDATE`/`DELETE`/`TRUNCATE`.
- **NestJS Module (`apps/backend/src/lab-orders/`)**:
  - `POST /lab-orders` — validates patient ownership, builds deterministic FHIR R4 `Bundle` or HL7 v2 `OML^O21`, persists order + payload SHA-256, and returns order DTO with SLA target hours.
  - `GET /lab-orders` & `GET /lab-orders/:id` — tenant-scoped listing and detail with attached ingestion receipts.
  - `POST /lab-orders/ingest/fhir` & `POST /lab-orders/ingest/hl7` — parses via `parseFhirPgxDiagnosticReport` / `parseHl7OruR01` fail-closed, correlates `placerOrderNumber` within the caller's tenant, stores an immutable `pgx_ingestion_receipts` row, and advances the order to `resulted` **only** when ingestion status is `ready`.

## 2. Out of Scope (Future Slices)

- Live external EHR/lab HTTP or MLLP transport, webhook signature verification per partner lab, and clinician UI screens.
