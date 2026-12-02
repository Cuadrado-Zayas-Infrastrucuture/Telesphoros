# Spec 058 — PGx Lab Orders & Fail-Closed Structured Ingestion UI

Status: Approved slice plan (`Slice 1` Patient Lab Orders & Outbound Payload Composer in progress; `Slice 2` Structured Result Ingestion Workbench follow-up)
Date: 2026-12-01
References: [Spec 057 Backend Lab Orders](../057-pgx-lab-orders-ingestion/spec.md), [ADR 0002](../../docs/adr/0002-structured-pgx-report-ingestion.md)

## 1. Purpose

Connects the clinician frontend directly to the tenant-scoped, RLS-enforced backend PGx lab ordering and fail-closed structured ingestion hub (`apps/backend/src/lab-orders/`):

1. **Patient-Scoped PGx Lab Orders & Turnaround SLA Tracker (Slice 1):** Lets `clinician` users view a patient's PGx lab orders (status, channel `FHIR R4` / `HL7 v2`, specimen, priority, TAT SLA `elapsedHours / slaTargetHours`, target genes, and outbound SHA-256 digest) and create new deterministic synthetic orders with quick-select allowlisted gene presets and copyable outbound `FHIR Bundle` / `HL7 OML^O21` payload preview.
2. **Fail-Closed Structured Result Ingestion Workbench (Slice 2):** Lets `clinician` users submit synthetic FHIR R4 Genomics JSON or HL7 v2 `ORU^R01` payloads, inspect immutable `pgx_ingestion_receipts` (`ready` vs `held`, exact `holdReasons`, correlated order, `rawPayloadSha256`, and canonical gene calls), and expand order rows to review attached receipts.

## 2. Non-Negotiable Safety & Role Boundaries

1. **Strict `clinician`-only UI (`403` avoidance):** Only callers holding the `clinician` role render `PatientLabOrdersSection` or call `/api/v1/lab-orders*`. `reader`, `reviewer`, and `admin` roles render nothing and fire zero lab-order requests.
2. **Identity-unknown recording hold (`B-D3`):** When a patient's identity cannot be loaded (`RecordingHeldContext` / `canWrite === false`), order creation and ingestion controls are withheld while existing orders remain read-only.
3. **Synthetic-only & no live dispatch disclosure:** Every ordering and ingestion surface clearly states: *"Synthetic data only. Not approved for clinical use. No live external lab dispatch."*
4. **Fail-closed hold visibility:** Any ingestion receipt with `status: 'held'` displays every `holdReasons` entry verbatim in warning amber (`bg-warning-surface`) and never implies readiness or lifts a clinical hold.
5. **Zero reassurance wording & strict branding:** Never uses `"safe"`, `"all clear"`, `"no interaction"`, `"not affected"`, `"normal response"`, `"OK"`, `"preferred"`, or `"best"`. Uses semantic design tokens only, `>= 44px` minimum touch targets, and one component per `.tsx` file (`check-foundation.mjs`).
