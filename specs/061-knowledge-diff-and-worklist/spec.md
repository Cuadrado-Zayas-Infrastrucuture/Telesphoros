# Spec 061 — Stale-Guideline Re-Evaluation Worklist & Deterministic Knowledge Diff Preview

Status: Slice 1 (Shared Types & Backend Stale-Knowledge Filter / Read-Only Diff API) in progress; Slice 2 (Worklist & Time-Travel Diff UI) follow-up
Date: 2026-12-02
References: [Spec 044 Genomic Profile](../044-genomic-profile-medication-check/spec.md), [Spec 049 Clinician Worklist](../049-clinician-worklist/spec.md)

## 1. Purpose

Turns Telesphoros's existing `knowledgeSetId` provenance tracking into an actionable, zero-guesswork clinician workflow:

1. **Stale-Knowledge Worklist Filter (Slice 1):** Extends `GET /api/v1/evaluations` with `knowledgeStatus=changed` (composing with `current=true`, `patientId`, `reportId`, `disposition`) so the worklist can list every current evaluation whose base `knowledgeSetId` differs from the currently loaded signed knowledge set for its evaluation kind (PDF vs. structured).
2. **Read-Only Deterministic Knowledge Diff Preview (Slice 1):** Adds `GET /api/v1/evaluations/:id/knowledge-diff` (`@Roles('clinician', 'reviewer', 'reader')`, tenant RLS scoped). Re-runs the pure deterministic `evaluate()` rules engine in-memory over the evaluation's stored `geneInputs` and active disputes overlay — with **zero ledger writes** — returning a strict `KnowledgeDiffDto` (`same | changed | unavailable`, `materiallyChanged`, and per-drug `before` vs. `after` diffs).
3. **Worklist "Guidelines updated" & Time-Travel Diff UI (Slice 2):** Adds a `HomeKnowledgeUpdates` section below `Held results` on `WorklistPage` and an on-demand *Compare with current guidelines* panel on `StoredResult` and `GenomicCheckRow`.

## 2. Non-Negotiable Safety Boundaries

1. **Strictly read-only preview:** `GET /api/v1/evaluations/:id/knowledge-diff` never writes to PostgreSQL, never mutates stored evaluations, and never lifts a hold.
2. **Tenant isolation & role separation:** Cross-tenant evaluation IDs return `404`; routes enforce `CLINICAL_READ_ROLES`.
3. **Base-knowledge parity:** Overlay disputes (`binding.overlay.baseKnowledgeSetId`) do not falsely trigger `knowledgeStatus=changed`.
4. **Fail-closed when knowledge is unloaded:** When the relevant knowledge set is not loaded, `knowledgeStatus=changed` returns zero false matches and `/knowledge-diff` returns `status: 'unavailable'` with `materiallyChanged: false`.
5. **Zero reassurance wording & synthetic disclosure:** All responses carry `previewOnly: true`, `clinicalUse: 'not-approved'`, `actionable: false`.
