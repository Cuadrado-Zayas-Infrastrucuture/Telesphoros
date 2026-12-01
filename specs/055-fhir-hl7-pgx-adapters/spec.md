# Spec 055: Deterministic FHIR R4 Genomics Reporting & HL7 v2 PGx Adapters

Date: 2026-12-01
Status: In Progress (Synthetic Only — `clinicalUse: "not-approved"`, `actionable: false`)
References: [ADR 0002](../../docs/adr/0002-structured-pgx-report-ingestion.md), [Spec 054](../054-pgx-ontology-schema-1-4/spec.md)

## 1. Purpose

Implement the pure, deterministic, fail-closed interchange layer in `packages/fhir-utils` (`@telesphoros/fhir-utils`) to support:

1. **Outbound electronic PGx test ordering** (enabling direct lab ordering and faster turnaround times):
   - FHIR R4 `Bundle` (`type: "transaction"`) with `ServiceRequest`, `Task`, `Specimen`, `Patient`, and `Practitioner`.
   - HL7 v2.5.1 `OML^O21^OML_O21` laboratory order messages (`MSH`, `PID`, `ORC`, `OBR`, `NTE`, `SPM`).
2. **Inbound direct structured PGx result ingestion** (aligned with ADR 0002 Tiers 2 & 3):
   - FHIR R4 Genomics Reporting IG `3.0.0` `Bundle` / `DiagnosticReport` (`51969-4`) + `Observation` parser.
   - HL7 v2.5.1 `ORU^R01` discrete LOINC-coded `OBX` parser (grouped by `OBX-4` Sub-ID).
   - Hash-only extraction of attached PDFs (`DocumentReference`, `presentedForm`, `OBX-2=ED`) as immutable audit attachments without PDF text/LLM parsing.

## 2. Clinical-Safety & Determinism Invariants

- **Zero network / zero DB / zero randomness:** Pure functions only. FHIR order `urn:uuid:*` references are derived deterministically via SHA-256 of `orderId` + resource role.
- **Strict allowlists:** Only allowlisted LOINC codes (`51969-4`, `81247-9`, `84413-4`, `48018-6`, `81263-6`, `81252-9`, `81290-9`, `82309-6`, `53037-8`, `82122-3`) and Tier-1 CPIC/FDA HGNC pharmacogenes are accepted.
- **Fail-closed holds:** Any missing provenance, non-final/unsupported status, unrecognized LOINC code, unallowlisted gene, conflicting duplicate target call, ambiguous/no-call value, missing assay limitations, malformed payload, or oversized payload (>2 MiB default) produces `status: "held"` with coded `holdReasons[]`.
- **Verbatim original text:** Every discrete call retains `originalText` exactly as reported by the laboratory.
- **No LLM/vision PDF parsing:** Embedded PDFs are hashed (`sha256` + `sizeBytes`) as `auditAttachments` only.

## 3. Out of Scope (Deferred to Spec 056)

- Backend database migrations (`pgx_orders`, `assay_manifests`), HTTP/webhook endpoints, worker polling, and live lab/EHR network transport.
