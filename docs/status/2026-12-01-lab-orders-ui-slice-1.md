# Spec 058 Slice 1: clinician PGx lab orders section and deterministic outbound payload composer

Date: 2026-12-01

Implements Slice 1 of the approved PGx Lab Orders & Fail-Closed Structured Ingestion UI (`specs/058-lab-orders-ingestion-ui/spec.md`) on `apps/frontend`:
- **Specification (`specs/058-lab-orders-ingestion-ui/spec.md`):** defines clinician-only role boundaries, `B-D3` identity-unknown write holds, synthetic-only / no-live-dispatch disclosures, and fail-closed ingestion receipt presentation.
- **Strict Zod API client (`labOrders.ts`, `labOrdersWords.ts`):** implements `listLabOrders()` and `createLabOrder()` against `/api/v1/lab-orders`, allowlisted PGx gene symbols (`ALLOWLISTED_PGX_GENE_SYMBOLS`), and 3 quick-select synthetic panel presets (*Cardiology / Antiplatelet*, *Psychiatry PGx*, *Comprehensive Starter*).
- **Patient Lab Orders UI (`PatientLabOrdersSection.tsx`, `LabOrderRow.tsx`, `LabOrderComposer.tsx`, `PatientPage.tsx`):** renders compact order rows (status word, `FHIR R4` / `HL7 v2` channel, specimen/priority, TAT SLA `elapsedHours / slaTargetHours`, target genes, outbound SHA-256 digest) and a collapsible synthetic order composer with deterministic outbound `FHIR Bundle` / `HL7 OML^O21` payload preview and clipboard copy, mounted strictly for `clinician` callers and gated on `!held`.

No backend route, database migration, dependency, Spanish text, branding policy hash, or CI configuration changed in this slice; fail-closed structured result ingestion workbench remains cleanly scoped for Slice 2.
