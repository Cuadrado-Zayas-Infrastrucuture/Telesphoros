# Operations overview for administrators (workflow #12)

Date: 2026-12-13

## Summary

Workflow review item #12: administrators had Usage (counts only) and Settings → Access review, but no view of the review
queue, evaluation dispositions and their ages, knowledge-set currency, ledger verification status, or the monthly
medication-list review (issue #246), which had no UI anywhere. This slice adds the one page that holds all five, built to
the batch-3 spec with Jan's decisions of 2026-12-13, all as recommended: D-1 counts, ages and ids only, never a drug
name, gene result, recommendation or patient label; D-2 the knowledge section shows id, mode, projected-at and counts
only — signer names and the signed date are not exposed by the public API and do not cross the public/private boundary;
D-3 ledger verification stays pipeline-gated, and the page reads the last checkpoint instead of verifying; D-4 any
administrator may record a medication-list review run; D-5 a new admin-only `/operations` page beside `/usage`, with the
review-queue section shipping real counts now that the review surface (#642) and the receipt rows (#650) have landed.
Deliberately not built: per-patient drill-down, access-review or usage duplication, any write to clinical state, and any
clinical value anywhere on the page.

- **Backend (`apps/backend/src/operations/`, admin role only, every answer parsed through its strict schema at the
  controller):** five section reads and the page's one write, each its own route so one failing section never takes the
  page with it — `GET /operations/review-queue`, `GET /operations/dispositions`, `GET /operations/knowledge`,
  `GET /operations/ledger`, `GET`/`POST /operations/medication-list-review`. All six are pinned in
  `apps/backend/test/route-set.json` with access `admin` and gate `always`; none is patient-scoped, so the access-review
  subject map needs no entry (they classify as `other`). The shared shapes live in
  `packages/shared-types/src/operations.ts`: buckets of `{count, oldestAt}`, and explicit off/not-available states that
  are never a zero.
- **Open questions, as resolved from the code:** O-1 the evaluations list's `disposition` filter accepts only `held` and
  `evaluated`; abstained and no-guideline are per-result outcomes, so the aggregate counts them over the results of
  current evaluations, and stale knowledge reuses the list's own `knowledgeChanged` rule. O-2 the aggregate is required:
  the evaluations list, the review queues and the ontology overview are all clinical or reviewer reads an administrator
  cannot call, so the operations reads narrow those services' answers server-side instead of opening the lists to admins.
  O-3 no last-verified read existed; the ledger section reads the tenant's latest `ledger_checkpoints` row (the
  application role already holds tenant-scoped SELECT) beside the in-process readiness and containment state, and says
  "never verified" when no checkpoint exists.
- **Review queue counts** come from a new `ReviewQueueService.counts()` over the same bounded scans the reviewer lists
  use, narrowed inside that service so no row and no patient label leaves it for an administrator. Findings and ingested
  receipts awaiting structured entry are counted apart — a receipt is the wait before findings exist — and together they
  are the findings queue's total. Quarantine is counted from the ledger store and is null where that store is absent;
  the section is off while the synthetic assessment is off, exactly as the review surface itself is. Captures have no
  queue read (spec 04 D-1) and are not counted.
- **Dispositions** come from a new aggregate on the ledger records repository
  (`operationsDispositionCounts`), reusing the current-evaluations definition the list itself uses, so the counts match
  the server's own totals for the same filters. The knowledge tokens are now exported from the lab-report module for the
  stale-knowledge count.
- **Medication-list review record (migration 0082):** `medication_list_reviews`, tenant-scoped forced RLS, append-only,
  classified in `append-only-tables.ts` and pinned in the schema-acceptance inventory. It stores who recorded a run,
  when, the verified list version it covered and that list's ingredient count — the server fills both in from the
  installed list, never the caller. The next due date is fixed arithmetic from the cadence (second Tuesday, 09:00
  America/Puerto_Rico) and is labelled as such; overdue means the most recent due time passed with no run recorded
  since it. The in-memory tier keeps runs in memory, as the lab orders do.
- **Frontend (`/operations`, lazy-loaded, `ADMIN_ROLES` only):** five sections, each with its own read, failure state,
  retry and read time. Linked from Settings → Administration beside "See usage", from the sidebar's administrator
  destinations (`SIDEBAR_WORDS.operations`, with its blank-Spanish row in `docs/design/spanish/ls2-shell.md`), and from
  Usage, which links back. The page's strings are inline English like Usage's: it is not a translated screen, so no LS3
  rows arise.
