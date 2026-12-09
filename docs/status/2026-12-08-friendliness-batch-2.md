# Friendliness batch 2: upload, sidebar, Help, sticky bar, refresh, titles

Date: 2026-12-08

## Summary

The remaining mechanical friendliness items: the upload gets a drag-and-drop zone and one consistent "up to 10 MiB" statement; the sidebar gains "Attach a report" (clinicians only) and keeps Recents when collapsed; "AI assistance" is named Help until a model is live; sticky-bar links move focus to their section; Reports Refresh is really disabled while loading; page titles share one h1 scale. The sign-in page already says accounts are by invitation only, so no line was added there.

- **apps/frontend/src/pages/UploadReportPage.tsx**: drag-and-drop on the file step, with the dropped file set on the form and shown in the native control; the description is one consistent statement (".pdf or .json" or ".json", up to 10 MiB).
- **apps/frontend/src/lib/productUploadSchema.ts, uploadReportSchema.ts**: the too-large error says 10 MiB, matching the backend's `MAX_REPORT_BYTES`.
- **apps/frontend/src/components/WorkspaceSidebar.tsx, styles/workspace.css**: "Attach a report" after Reports, for writers only; the rule hiding Recents when collapsed is gone.
- **apps/frontend/src/lib/helpWords.ts** and the Help comments: the page is named Help (button, title, ask, conversation, answers, refusal) until a model is live; the route and the article question "What can AI assistance answer?" are unchanged.
- **apps/frontend/src/components/patients/PatientStickyBar.tsx**: following a section link moves keyboard focus to the section (a tab stop is added only if the target has none); the link stays a plain deep link.
- **apps/frontend/src/pages/ReportsPage.tsx**: Refresh uses `disabled`, not `aria-disabled`, and no longer needs its click guard.
- **apps/frontend/src/pages/PatientPage.tsx, FollowupsPage.tsx**: the h1s are `text-3xl`, matching worklist and reports.
