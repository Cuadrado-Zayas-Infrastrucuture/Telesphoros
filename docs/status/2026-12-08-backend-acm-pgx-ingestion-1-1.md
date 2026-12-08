# Backend Lab-Orders ACM v1.0 & pgx-ingestion-1.1 Fail-Closed Binding

Date: 2026-12-08

## Summary

Wired optional Assay Coverage Manifest (`acm-1.0`) SHA-256 verification and `pgx-ingestion-1.1` binding into `apps/backend/src/lab-orders` with zero database migrations and 100% backwards compatibility for `pgx-ingestion-1.0`.

- **Schemas & Controller (`apps/backend/src/lab-orders/lab-orders.schemas.ts`, `lab-orders.controller.ts`):** Added optional `assayManifest`, `biogeographicalGroup`, `failedLociByGene`, and `cnvRegionCountsByGene` fields to `ingestFhirBodySchema` and `ingestHl7BodySchema`, widened `IngestionReceiptRecord.canonicalResult` to `PgxCanonicalIngestionResult | PgxCanonicalIngestionResultV11`, and forwarded them from `LabOrdersController` to `LabOrdersService`.
- **Fail-Closed Service Binding (`apps/backend/src/lab-orders/lab-orders.service.ts`):** Bound incoming FHIR/HL7 results via `bindIngestionResultToAssayManifest` when `assayManifest` is supplied, and enforced `order.assayManifestId === manifest.manifestId` (failing closed as `held` with `assay-manifest-mismatch` if pinned order kit differs). Held receipts never advance the lab order to `resulted`.
- **Verification (`apps/backend/src/lab-orders/lab-orders.service.spec.ts`):** Added unit tests covering tampered manifest hold, order-vs-manifest mismatch hold, and valid `pgx-ingestion-1.1` promotion to `resulted`.
