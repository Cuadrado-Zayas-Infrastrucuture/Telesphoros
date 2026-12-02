# Spec 058 Slice 2: Fail-Closed Structured Result Ingestion Workbench & Expandable Order Receipts UI

Date: 2026-12-02

## What changed

- **API client & schemas (`apps/frontend/src/lib/labOrders.ts`, `labOrdersWords.ts`):** Added Zod schemas for `IngestionReceiptDto` (`fhir-r4-genomics-3.0.0` / `hl7-v2-oru-r01`, `ready` / `held`, `holdReasons`, `canonicalResult.findings`) and `GetLabOrderResponse`, plus `getLabOrder()`, `ingestFhirResult()`, `ingestHl7Result()`, and `MAX_INGESTION_FILE_BYTES` (`2 MiB`).
- **Receipt inspection card (`apps/frontend/src/components/patients/IngestionReceiptCard.tsx`):** Renders immutable `pgx_ingestion_receipts` with `Ready` vs `Held` status, verbatim `holdReasons` in `bg-warning-surface`, correlation metadata (`placerOrderNumber`, `fillerOrderNumber`, `sourceReportId`, `rawPayloadSha256`), and parsed canonical findings (`gene`, `hgncId`, `reportedCall`, `labPhenotype`, `analyticalState`, `limitations`).
- **Structured result ingestion workbench (`apps/frontend/src/components/patients/LabResultIngestionPanel.tsx`):** Clinician-only workbench supporting FHIR R4 Genomics JSON (`POST /api/v1/lab-orders/ingest/fhir`) and HL7 v2 `ORU^R01` (`POST /api/v1/lab-orders/ingest/hl7`) via paste or bounded (`<= 2 MiB`) local synthetic file load, displaying the returned receipt immediately and triggering parent order refresh.
- **Expandable order receipts (`apps/frontend/src/components/patients/LabOrderRow.tsx`, `PatientLabOrdersSection.tsx`):** Added on-demand `Inspect receipts` / `Hide receipts` calling `GET /api/v1/lab-orders/:id` and wired `Ingest structured result` gated strictly on `canWrite` (`B-D3` identity-unknown hold respected).
- **Tests & E2E (`PatientLabOrdersSection.test.tsx`, `apps/frontend/e2e/genomic-profile.spec.ts`):** Added red-first Vitest coverage for FHIR `ready` ingestion, HL7 `held` ingestion with verbatim `holdReasons`, expandable receipts, `canWrite=false` withholding, zero reassurance wording, and `vitest-axe` zero violations, plus Playwright E2E coverage for `PGx lab orders` layout and WCAG A/AA checks.
