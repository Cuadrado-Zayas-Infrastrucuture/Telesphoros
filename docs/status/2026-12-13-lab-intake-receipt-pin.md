# Lab-intake receipt row in the review queue (narrowed slice 1, option D, pin dropped)

Date: 2026-12-13

## Summary

- Slice 1 as originally specified is blocked: a stored structured revision's `laboratoryReport` is parsed by `syntheticPgxLabReportSchema`, whose gene enum is the invented GENEA–GENED only, so real genes would fail the parse on every read; and `save` requires an uploaded verified file plus a verified patient-link decision, which the report shell lacks. This PR builds the narrowed slice (option D) instead: it surfaces the wait, and does not close the receipt → review loop.
- Decision B (2026-12-13, Jan): the file-pin is dropped. The database check constraint `reports_pin_after_upload` (migration 0010) forbids pinning a file to a report that has not been uploaded, and the guard spec requires that only a committed intake attempt sets `uploaded_at`, so the pin could satisfy neither. `pinServerFile`, `ServerFilePin`, and `canonicalIngestionObjectKey` are removed entirely; no constraint was changed and the pin was not made to count as an upload. The canonical JSON already lives immutably in the ingestion receipt (`canonical_result` JSONB), so nothing a clinician needs is lost.
- The findings queue now also lists ingested receipts still awaiting structured entry, oldest first beside the findings rows: the receipt arrived, its status (`ready`, or `held` with its `holdReasons` verbatim), and that it awaits structured entry by a clinician. One row per distinct result (a re-ingest of the same payload is the same result, newest receipt wins); none once a structured revision is stored for the linked report. The row has no decision control (`canDecide` is always false).
- An ingested report also appears in the patient-links queue as unverified (that is the real next step: the link is genuinely undecided). Its structured preview cannot be read yet, because the preview parses the file as a synthetic PGx package and the canonical JSON is not one — deciding the link for an ingested result, and reading the canonical file as a preview, are follow-ups, not this slice.
- The lab partner guide (PR #649) says the receipt-to-review handoff is "the next build". That sentence stands: the handoff is now the queue row, and the loop still is not closed.

## Verification

- Made via API edits with CI as verification; no local checkout, build, or test run was possible (repo hooks can run code; local execution is blocked).
- Tests added: receipt rows for ready and held receipts, re-ingest dedupe, the row leaving once a revision is stored, the patient-gone skip, and the 500-receipt scan bound; the receipt-row schema and the mixed findings envelope; the frontend receipt-row rendering. A duplicate ready ingest still creates no duplicate report. The pin tests were removed with the pin.
- Not verified locally: TypeScript, lint, and the test suites run only in CI. The PostgreSQL `listReceipts` implementation follows the existing `listReceiptsForOrder` pattern by hand; it is exercised only by the in-memory implementation in tests, not against a live database.
