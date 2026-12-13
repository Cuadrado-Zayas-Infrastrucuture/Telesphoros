# Production review surface (workflow #4, frontend slice)

Date: 2026-12-09

## Summary

Workflow review item #4: a reviewer had no screen for the middle step of the clinical loop (store → independent review → deterministic evaluate) in the hosted
environment, and an administrator could not see the review queue at all. The backend slice already on this branch added two reviewer-only queue reads under
the synthetic-assessment gate; this slice adds the `/review` page that reads them. Decisions as built: D-1 only the synthetic-assessment review path ships
now, and the capture section is an off state with no read behind it; D-2 one page with three sections plus quarantine; D-3 reviewer-role review is enough,
no signer gates; D-4 a reviewer retracts a quarantined evaluation as wrong-patient on this surface; D-5 a rejected capture leaves the queue awaiting a new
upload (stated on the page, no behaviour in this slice); D-6 a reviewer sees every tenant item, and their own items are shown as "waiting for another
reviewer" with the decide button disabled and its reason in plain text. Deliberately not built: the capture queue read, evaluation from this surface,
upload, corrections/disputes UI, and any clinical value in the queue.

- **Backend (already on this branch, summarised from the files read):** `ReviewQueueController` / `ReviewQueueService`
  (`apps/backend/src/patient-identity/review-queue.*.ts`) — `GET /api/v1/review/patient-links` lists reports whose link is undecided for the file they hold
  now, `GET /api/v1/review/findings` lists reports with a stored structured revision still awaiting review; reviewer only, synthetic-assessment gate (503
  `SERVICE_UNAVAILABLE` when off), rows oldest first, `canDecide: false` for the reviewer's own reports, `total` counting waiting rows among a 500-report
  examined window. Both routes are pinned in `apps/backend/test/route-set.json` with access `reviewer` and gate `synthetic-assessment`. The writes this page
  calls already existed: patient-link decide (`POST /reports/:id/structured-preview/patient-link`, `StructuredPreviewService.decide`, fingerprint-bound),
  finding review (`POST /reports/:id/structured-preview/review`, `StructuredRecordsService.review`), quarantine list
  (`GET /patient-link/quarantine`, pipeline gate, 503 `PIPELINE_DISABLED` in staging) and retraction (`POST /evaluations/:id/corrections`).
  O-1: the patient-link decide route is reachable in staging — it is the synthetic-assessment-gated structured-preview route, not the pipeline-gated
  `POST /reports/:id/patient-link/decisions`. O-2: the quarantine read existed server-side with no frontend read before this slice. O-3: the finding-review
  write is `StructuredRecordsService.review` via `recordReview`, which inserts into `structured_finding_reviews` and appends the ledger record event in the
  same transaction, and the second-person rule is also DB-enforced as SR004.
- **Route (`apps/frontend/src/app/routes.tsx`, `apps/frontend/src/pages/ReviewPage.tsx`):** `/review`, lazy-loaded like every other route, under
  `RequireRole` with `['reviewer']` only and `handle.screen: 'review'`; `/local-review` stays dev-only and unchanged. The sidebar gains a reviewer-only
  "Review" destination the same way the other destinations are listed (`WorkspaceSidebar.tsx`, `SIDEBAR_WORDS.review`, `docs/design/spanish/ls2-shell.md`
  row added); the held-results queue page has no sidebar entry, but the follow-ups queue — the pattern this page follows — does.
- **Queue (`apps/frontend/src/lib/reviewQueue.ts`, `apps/frontend/src/components/workspace/ReviewQueue.tsx`):** a thin page plus a queue component following
  the held-results pattern exactly (keyed section reads, per-section failure lines with their own retry, paging, rows oldest first). Sections: Captures (off
  state, no read; the D-5 rule is stated in words and in a code comment), Patient links and Findings (new queue reads; 503 `SERVICE_UNAVAILABLE` renders as
  each section's off state), Quarantine (existing quarantine read; 503 `PIPELINE_DISABLED` renders as its off state). Rows carry counts, states and fixed
  words only — never a clinical value. A decided row leaves the queue on the next read: closing a row re-reads its section.
- **Evidence and decisions (in place, follow-ups inbox pattern):** opening a row shows the evidence and decision controls in place, never a navigation away.
  `ReviewPatientLinkDetail.tsx` reads the structured preview (selected patient, patient reference on file, link state, fingerprint) and records the
  patient-link decision against that fingerprint, then shows what the decision record carries (decision, method and reason, when it was recorded, the
  fingerprint — the decision read carries no recording member, so none is shown). `ReviewFindingsDetail.tsx` reads the preview plus the saved-findings
  record and records one review per finding with the existing default reasons, then shows each recorded decision, its reason and when it was decided.
  No decision is edited in place. Ledger-verify status does not belong here (spec 12).
- **Quarantine retraction (`ReviewQuarantineDetail.tsx`, D-4):** each still-active evaluation offers a retraction as wrong-patient. The control learns
  `previousCorrectionId` from the evaluation read itself (`GET /evaluations/:id`, whose `corrections` are oldest first — the same read the dev operations
  page uses), taking the last correction's id and omitting it when there is none; the server refuses a stale chain, and the detail says to reload. In
  staging the quarantine section is off (pipeline 503), so the control is unreachable there — it is built correctly anyway.
- **Words (`apps/frontend/src/lib/words/review.ts`, `docs/design/spanish/ls3-review.md`, `apps/frontend/src/lib/words/ls3ReviewList.test.ts`):** the review
  page is a new screen, so it gets its own table (`REVIEW_WORDS`, clinical, id `review`) rather than an extension of the patient table, registered in
  `SCREEN_TABLES.review` with `review` added to `SCREENS`; the route names it, and the words test's named-screens set now includes it. The doc lists all
  109 strings with English filled and Spanish blank for the founders, kept in step by the new list test mirroring the patient one. No Spanish invented.
- **Tests:** new `reviewQueue.test.ts` (lib: listed/off/failed, paging, `canDecide` passthrough, preview/record reads, decide/review writes with their
  fingerprint-bound bodies, retraction naming the last correction and omitting it when there is none, 409 mappings) and new `ReviewQueue.test.tsx`
  (sections, empty and off states, per-section failure with its own retry, in-place detail, decide disabled with its reason, decided row leaves on re-read,
  quarantine retraction, paging). The auth module is mocked by spreading the real module and overriding only `useAuth` (the DrugPicker pattern); every
  `beforeEach` uses a block body, never returning a mock. `WorkspaceSidebar.test.tsx` expectations now include the reviewer-only Review destination.
