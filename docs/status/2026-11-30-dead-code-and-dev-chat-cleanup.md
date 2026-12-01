# Dead-code, wrapper, and dev chat preview cleanup

Date: 2026-11-30

Removed dead files, unused repository methods, pass-through re-export wrappers, orphaned frontend dependencies, and the retired dev-only AI chat preview stack:

- **Frontend dead code & dependencies (`apps/frontend`):** removed unused `OptimizedPicture.tsx`, `vite-imagetools`, `sharp`, and the `*&as=picture` type declaration; removed unused `SkeletonCard.tsx`, `SkeletonText.tsx`, and `AssistantPreviewCard.tsx`; removed pass-through barrels `lib/helpConversation.ts` and `lib/helpSearch.ts` in favor of direct `@telesphoros/help-content` imports; tightened internal helper exports in `HelpQuote.tsx`, `accessReview.ts`, `demographicsDraft.ts`, and `uploadRecovery.ts`.
- **Dev-only AI chat preview stack (`apps/frontend`):** removed `SyntheticAssistant.tsx`, `ResponseBasis.tsx`, `components/prompt-kit/`, `components/motion-primitives/`, `BrandBackdrop.tsx`, `PastReports.tsx`, `WorkspaceBar.tsx`, `LocalInterpretationPage.tsx`, `LocalWorkspacePage.tsx`, `useSyntheticChat.ts`, `syntheticChatTransport.ts`, `interpretationDemo.ts`, `uploadSteps.ts`, `reportTypeFor.ts`, their CSS files and preview-only `local-e2e` specs, and the `ai` and `@ai-sdk/react` dependencies; removed `/local-interpretation` and `/local-workspace` routes and navigation links, simplified `localWorkspace.ts` and `MascotWelcome.tsx`, and removed the unused `shell-sidebar.workspace` word entry from `lib/words/shell.ts` and `docs/design/spanish/ls2-shell.md`.
- **Backend & worker (`apps/backend`, `apps/worker`, `apps/ai-service`):** deleted unused `services/report-lookup/messages.ts`, unused `ReportsRepository.hasAttempts` and `LedgerRecordsRepository.activeDisputeCount` methods, un-exported internal helpers in `storage/postgres/result-renders.ts`, removed worker pass-through files (`log.ts`, `pool-limits.ts`, `runner.ts`) in favor of direct `@telesphoros/jobs` imports, and removed empty `.gitkeep` scaffolds under `apps/`.

No clinical logic, database schema, migration, Terraform, or AWS configuration changed.
