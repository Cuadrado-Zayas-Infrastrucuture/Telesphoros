# Spec 065 — Backend PGx AI Context Wiring (`apps/backend/src/pgx-ai-context/`)

Status: Implemented (synthetic / read-only, clinical hold intact)
Date: 2026-12-02
References: [Spec 059 AI PGx Context & Sensors](../059-ai-pgx-context-sensors/spec.md), [Spec 044 Genomic Profile](../044-genomic-profile/spec.md)

## 1. Purpose

Connects `apps/backend` to `@telesphoros/ai-service`'s deterministic `projectAiPgxContext`, `verifyAgainstPgxContext` (`P1`–`P5`), and `queryZoneKGrounding` exports through a read-only, fail-closed NestJS module (`PgxAiContextModule`):

1. `GET /patients/:id/pgx-ai-context` — Reads a patient's genomic profile via `GenomicProfileService` (preserving the MD-6 boundary), strips direct identifiers (never reading `patient_demographics`), maps resolved genes/phenoconversion notices/drug assessments into `AiPgxContextInput`, and projects a deterministic, SHA-256-digested `AiPgxContext` (or fails closed with `status: 'held'` and explicit `holdReasons` when no knowledge set is loaded, gene conflicts exist, or zero resolved PGx genes exist).
2. `POST /patients/:id/pgx-ai-context/verify-draft` — Checks a candidate draft with both sets of sensors: `P1`–`P5` against the patient's deterministic `AiPgxContext`, as [spec 059](../059-ai-pgx-context-sensors/spec.md) section 1 defines them, and `S1`–`S6` against the one shown result for the drug, as [spec 003](../003-llm-harness/spec.md) FR-004 defines them. Fails closed when the patient context is held, when the draft has no labelled `statements` or no `rxcui`, when `draftText` is not exactly those statements joined by one space, and when there is not exactly one shown, current, conflict-free result to check against. `passed` means that every check ran and none held; it never approves a draft.
3. `GET /pgx-ai-context/grounding` — Executes deterministic, zero-PHI Zone K grounding retrieval over verified guideline cells and listed gene modifiers from the loaded `KnowledgeSet` and `GeneModifierSet`. Unverified and disputed guideline cells are strictly excluded.

## 2. Non-Negotiable Safety Boundaries

- **Clinical Hold Intact:** Does not read `PGX_CLINICAL_HOLD_LIFTED`, does not construct any LLM model client, and makes zero network or model calls (`.github/ci/clinical-hold.test.mjs` remains green).
- **Non-Actionable & PHI-Classified:** Every projected context carries `clinicalUse: 'not-approved'`, `actionable: false`, and `dataClass: 'phi'`.
- **No DB Migrations / Read-Only:** Writes nothing to PostgreSQL or object storage and requires zero schema migrations.
- **Strict Input & Output Validation:** Every `@Param`, `@Query`, and `@Body` uses `ZodValidationPipe`, and every response is parsed against its strict Zod schema.

## 3. Amended 2026-12-21

- **The `P1`–`P5` list is corrected.** This spec listed them with other meanings than spec 059. The code and its tests follow spec 059, so spec 059 is the only definition.
- **`P1`–`P5` are not enough alone.** They let through a drug that is not in the result, a reassurance, the wrong phenotype for the right gene, a reversed direction and an invented dose. `S1`–`S6` hold all five, and the five are permanent test cases.
- **Known limit.** When a listed medication may change a gene's effect, `P3` asks a draft that states the phenotype to name that medication or the review, and `S2`/`S3` allow only the result's own words. Such a draft is held until the two rules are reconciled. That is the safe direction.
