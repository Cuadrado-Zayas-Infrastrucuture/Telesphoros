# Spec 057: Backend PGx Lab Orders & Direct Structured Result Ingestion Hub

Date: 2026-12-01

Added migration `0080_pgx_lab_orders_and_manifests` (`assay_manifests`, forced-RLS `pgx_lab_orders`, and append-only forced-RLS `pgx_ingestion_receipts`) and `apps/backend/src/lab-orders/` wiring `@telesphoros/fhir-utils` into tenant-scoped PGx order creation (`POST/GET /lab-orders`) and fail-closed FHIR R4 / HL7 v2 result ingestion (`POST /lab-orders/ingest/{fhir,hl7}`), with full catalog/schema/RLS verification.
