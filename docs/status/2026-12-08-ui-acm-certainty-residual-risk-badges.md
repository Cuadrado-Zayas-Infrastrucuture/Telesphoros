# Surface ACM v1.0 Reference Certainty & Residual False-Negative Risk Badges in Lab Order Receipts UI

Date: 2026-12-08

## Summary

Surfaced Assay Coverage Manifest (`acm-1.0` / `pgx-ingestion-1.1`) provenance, reference-call certainty, *CYP2D6* hybrid degradation warnings, and ancestry-stratified residual false-negative risk badges inside `IngestionReceiptCard` with zero reassurance language and full branding-token compliance.

- **Client Schemas & Copy (`apps/frontend/src/lib/labOrders.ts`, `labOrdersWords.ts`):** Extended `canonicalFindingSchema` and `ingestionReceiptSchema` with optional `referenceCertainty`, `hybridDetectionDegraded`, `residualRisk`, and `canonicalResult.assay` (`manifestId`, `manifestSha256`) fields, and added zero-reassurance plain-text labels (`REFERENCE_CERTAINTY_LABELS`, `RESIDUAL_RISK_BAND_LABELS`).
- **UI Rendering (`apps/frontend/src/components/patients/IngestionReceiptCard.tsx`):** Rendered compact ACM manifest provenance and per-finding semantic badges using existing `tokens.css` classes (`border-warning bg-warning-surface text-foreground` / `border-divider bg-surface`).
- **Tests (`apps/frontend/src/components/patients/PatientLabOrdersSection.test.tsx`):** Added Vitest + `vitest-axe` coverage verifying ACM manifest provenance, `Assumed reference (*1 — not assayed)`, `Residual false-negative risk: elevated`, `CYP2D6 structural hybrid detection degraded`, zero reassurance language, and zero WCAG A/AA violations.
