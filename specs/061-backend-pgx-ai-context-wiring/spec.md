# Spec 061 — Backend PGx AI Context Wiring (`apps/backend/src/pgx-ai-context/`)

Status: Implemented (synthetic / read-only, clinical hold intact)
Date: 2026-12-02
References: [Spec 059 AI PGx Context & Sensors](../059-ai-pgx-context-sensors/spec.md), [Spec 044 Genomic Profile](../044-genomic-profile/spec.md)

## 1. Purpose

Connects `apps/backend` to `@telesphoros/ai-service`'s deterministic `projectAiPgxContext`, `verifyAgainstPgxContext` (`P1`–`P5`), and `queryZoneKGrounding` exports through a read-only, fail-closed NestJS module (`PgxAiContextModule`):

1. `GET /patients/:id/pgx-ai-context` — Reads a patient's genomic profile via `GenomicProfileService` (preserving the MD-6 boundary), strips direct identifiers (never reading `patient_demographics`), maps resolved genes/phenoconversion notices/drug assessments into `AiPgxContextInput`, and projects a deterministic, SHA-256-digested `AiPgxContext` (or fails closed with `status: 'held'` and explicit `holdReasons` when no knowledge set is loaded, gene conflicts exist, or zero resolved PGx genes exist).
2. `POST /patients/:id/pgx-ai-context/verify-draft` — Evaluates any candidate explanation text against the patient's deterministic `AiPgxContext` using the `P1`–`P5` verification sensors (`P1` phenotype/diplotype fidelity, `P2` phenoconversion acknowledgment, `P3` grounded drug scope, `P4` assay limitation disclosure, `P5` zero reassurance wording). Fails closed when the patient context is held.
3. `GET /pgx-ai-context/grounding` — Executes deterministic, zero-PHI Zone K grounding retrieval over verified guideline cells and listed gene modifiers from the loaded `KnowledgeSet` and `GeneModifierSet`. Unverified and disputed guideline cells are strictly excluded.

## 2. Non-Negotiable Safety Boundaries

- **Clinical Hold Intact:** Does not read `PGX_CLINICAL_HOLD_LIFTED`, does not construct any LLM model client, and makes zero network or model calls (`.github/ci/clinical-hold.test.mjs` remains green).
- **Non-Actionable & PHI-Classified:** Every projected context carries `clinicalUse: 'not-approved'`, `actionable: false`, and `dataClass: 'phi'`.
- **No DB Migrations / Read-Only:** Writes nothing to PostgreSQL or object storage and requires zero schema migrations.
- **Strict Input & Output Validation:** Every `@Param`, `@Query`, and `@Body` uses `ZodValidationPipe`, and every response is parsed against its strict Zod schema.
