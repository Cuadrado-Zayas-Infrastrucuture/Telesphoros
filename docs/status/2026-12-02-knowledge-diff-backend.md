# Spec 061 Slice 1: Stale-Knowledge Worklist Filter & Read-Only Knowledge Diff API

Date: 2026-12-02

## What changed

- **Specification (`specs/061-knowledge-diff-and-worklist/spec.md`):** Documented the stale-knowledge worklist filter (`knowledgeStatus=changed`) and read-only deterministic `GET /api/v1/evaluations/:id/knowledge-diff` preview contract.
- **Shared types (`packages/shared-types/src/lab-report.ts`):** Extended `evaluationListQuerySchema` with optional `knowledgeStatus: 'changed'` and added strict `knowledgeDiffDtoSchema` (`same | changed | unavailable`, `materiallyChanged`, `drugDiffs`, `previewOnly: true`, `clinicalUse: 'not-approved'`, `actionable: false`).
- **Stale-knowledge SQL filter (`apps/backend/src/storage/ledger-records.repository.ts`, `postgres/ledger-records.repository.ts`):** Added parameterized `knowledgeChanged` filtering in `PostgresLedgerRecordsRepository.listIn()` comparing `COALESCE(e.binding->'overlay'->>'baseKnowledgeSetId', e.knowledge_set_id)` against the loaded knowledge set for each evaluation's kind (PDF vs. structured).
- **Read-only diff builder & endpoint (`apps/backend/src/lab-reports/knowledge-diff.ts`, `evaluations.service.ts`, `evaluations.controller.ts`):** Added `buildKnowledgeDiff()` and `GET /api/v1/evaluations/:id/knowledge-diff` (`@Roles(...CLINICAL_READ_ROLES)`, tenant-scoped, zero ledger writes), re-evaluating stored `geneInputs` in-memory with active dispute overlays via the canonical `evaluate()` engine.
- **Tests (`apps/backend/src/lab-reports/knowledge-diff.spec.ts`, `packages/shared-types/src/shared-types.test.ts`):** Added unit tests covering `outcome-changed`, `wording-changed`, `added`, `removed`, `unchanged`, `unavailable`, `404` isolation, zero writes, and schema validation.
