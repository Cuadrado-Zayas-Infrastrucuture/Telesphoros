# Audit fixes for December 22–28 PRs (pagination, citations, export gating, refresh)

Date: 2026-12-28

Fixes defects and minor dead code identified in an audit of PRs #685–#707:

- **Linked results pagination (`ResultsList.tsx`):** searching for a `?result=` link now starts at page 1 (fixing a false "not in this patient's stored results" warning when re-following a page-1 link from page > 1) and tracks the committed read so landing on page > 1 no longer triggers a duplicate fetch.
- **PGx AI context citations (`pgx-ai-context.mapper.ts`):** `mapDraftResult` and `extractCitationLocator` now read `table`, `row`, and `column` from the stored nested `citation.locator` shape (falling back to top-level keys) instead of substituting `'not recorded'`.
- **Profile & decision refresh (`useGenomicProfile.ts`, `useRecordedDecisions.ts`, `usePatientEvaluations.ts`, `clinicianDecisions.ts`):** `useGenomicProfile` clears `failed` when a subsequent `refresh()` succeeds; `useRecordedDecisions` refreshes on `window.focus` and clears stale IDs when `wanted` empties; multi-page merged-patient reads reuse verified patient IDs within a single read loop.
- **Export gating (`PatientTabs.tsx`, `PatientExportMenu.tsx`):** hides the handover summary option and panel for `reader` roles (which lack `/followups` read permission) and while patient identity is unknown (`held`).
- **Home search & session launcher (`HomePatientSearch.tsx`, `scripts/session/start.cjs`):** `HomePatientSearch` no longer leaves `entered` armed after Enter on an already-loaded partial search; `start.cjs` signals detached process groups on shutdown and falls back to `python3` beside `moto_server`.
- **Dead-code cleanup:** removed unused `holdReasonsLabel` in `labOrdersWords.ts` and dropped unused `export` modifiers on internal-only symbols in `heldResults.ts`, `otherResults.ts`, `patientTabs.ts`, and `pgx-ai-context.mapper.ts`.
