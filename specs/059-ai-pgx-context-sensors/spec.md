# Spec 059: Deterministic `AiPgxContext` Projector & Expanded PGx Context Sensors

Date: 2026-12-02
Status: In Progress (Synthetic Only — `clinicalUse: "not-approved"`, `actionable: false`, clinical hold untouched)
References: [Spec 054](../054-pgx-ontology-schema-1-4/spec.md), [Spec 057](../057-pgx-lab-orders-ingestion/spec.md)

## 1. Purpose

Provide a pure, deterministic, zero-network AI context projection and verification layer in `apps/ai-service/src/pgx-context/`:

1. **`AiPgxContext` Projector (`schema.ts`, `projector.ts`):**
   - Flattened + JSON-LD (`@context` for HGNC, RxNorm, LOINC, PharmVar, CPIC, SNOMED) envelope carrying `patientContext` (pseudonymous `ageBand` + `activeMedications`), `geneFindings` (with `activityScore`, `copyNumber`, `phenoconversionNotices`, `assayLimitations`), and `deterministicDrugAssessments`.
   - Computes a canonical SHA-256 `contextDigest`, enforces `dataClass: "phi"` (per R1), and refuses direct patient identifiers (email, SSN, MRN, phone) and duplicate gene findings.
2. **Expanded Verifier Sensors `P1`–`P5` (`sensors.ts`):**
   - `P1`: Ungrounded pharmacogene or star-allele diplotype mentions.
   - `P2`: Mismatched activity score or copy number.
   - `P3`: Phenoconversion omission when `effectivePhenotype !== genotypePhenotype`.
   - `P4`: Contradiction of recorded `assayLimitations`.
   - `P5`: Ungrounded RxCUI or unsupported recommendation strength.
3. **Zone K Read-Only Grounding Helper (`zone-k-grounding.ts`):**
   - Pure, zero-PHI deterministic lookup over in-memory Zone K guideline, FDA modifier, and `AssayManifest` limitation chunks.

## 2. Boundary Invariants

- Pure TypeScript using only `zod` and `node:crypto` (no new dependencies, no DB migrations, no network/file I/O, no changes to `liveReadiness()` or clinical-hold enforcement).
