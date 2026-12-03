# Spec 061 Slice 2: Stale-Guideline Worklist Section & On-Demand Knowledge Diff UI

Date: 2026-12-02

## What changed

- **Client & isolated draft copy (`apps/frontend/src/lib/knowledgeUpdates.ts`, `knowledgeDiffWords.ts`):** Added `readKnowledgeUpdates()` (`GET /api/v1/evaluations?current=true&knowledgeStatus=changed&page=1&pageSize=5`) and `getEvaluationKnowledgeDiff()` (`GET /api/v1/evaluations/:id/knowledge-diff`) with strict Zod validation and draft English copy (zero reassurance terms).
- **Worklist section (`apps/frontend/src/components/workspace/HomeKnowledgeUpdates.tsx`, `WorklistPage.tsx`):** Mounted *Guidelines updated* directly below *Held results* with isolated loading/off/empty/retry states, server total counts, and direct links to `/patients/:id#patient-results`.
- **On-demand Time-Travel Diff (`apps/frontend/src/components/patients/KnowledgeDiffPanel.tsx`, `StoredResult.tsx`, `GenomicCheckRow.tsx`):** Added collapsible *Compare with current guidelines* panel rendering recorded vs. current guideline outcomes side-by-side under a fixed preview-only banner (`Preview only — not saved`), mounted on both `StoredResult` (`advisory.knowledge.status === 'changed'`) and `GenomicCheckRow` (`check.knowledgeChanged`).
- **Tests & E2E (`KnowledgeDiffPanel.test.tsx`, `WorklistPage.test.tsx`, `apps/frontend/e2e/worklist-home.spec.ts`):** Added red-first Vitest + `vitest-axe` coverage and extended Playwright E2E coverage for `Guidelines updated` layout and WCAG A/AA checks.
