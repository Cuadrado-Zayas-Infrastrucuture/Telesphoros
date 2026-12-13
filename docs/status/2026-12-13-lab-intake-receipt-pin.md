# Lab-intake receipt pin and review-queue row (narrowed slice 1, option D)

Date: 2026-12-13

## Summary

- Slice 1 as originally specified is blocked: a stored structured revision's `laboratoryReport` is parsed by `syntheticPgxLabReportSchema`, whose gene enum is the invented GENEA–GENED only, so real genes would fail the parse on every read; and `save` requires an uploaded verified file plus a verified patient-link decision, which the report shell lacks. This PR builds the narrowed slice (option D) instead: it pins the file and surfaces the wait, and does not close the receipt → review loop.
- When `recordIngestion` creates the report shell for a `ready` result, the canonical ingestion JSON is now stored as that report's file: content-addressed under `reports/<tenant hash>/<report id>/canonical/<sha256>.json`, SHA-256 recorded, verified by `storage.inspect` (version, SHA-256, size, content type) the same way the intake path verifies a file. No findings are parsed out of it, no structured revision is written, no genes are mapped.
- The findings queue now also lists ingested receipts still awaiting structured entry, oldest first beside the findings rows: the receipt arrived, its status (`ready`, or `held` with its `holdReasons` verbatim), and that it awaits structured entry by a clinician. One row per distinct result (a re-ingest of the same payload is the same result, newest receipt wins); none once a structured revision is stored for the linked report. The row has no decision control (`canDecide` is always false).
- A pinned ingested report also appears in the patient-links queue as unverified (that is the real next step: the link is genuinely undecided). Its structured preview cannot be read yet, because the preview parses the file as a synthetic PGx package and the canonical JSON is not one — deciding the link for an ingested result, and reading the canonical file as a preview, are follow-ups, not this slice.
- The lab partner guide (PR #649) says the receipt-to-review handoff is "the next build". Once this PR lands, that sentence is stale: the handoff is now the pinned file plus the queue row, and the loop still is not closed. The guide needs a follow-up update.

## Verification

- Made via API edits with CI as verification; no local checkout, build, or test run was possible (repo hooks can run code; local execution is blocked).
- Tests added: a ready receipt pins the canonical JSON with matching SHA-256 and a readable file; a held receipt pins no file; a duplicate ingest replays the same pinned file with no duplicate report; an unversioned store fails the ingest and a retry repairs the shell; receipt rows for ready and held receipts, re-ingest dedupe, the row leaving once a revision is stored, the patient-gone skip, and the 500-receipt scan bound; the receipt-row schema and the mixed findings envelope; the frontend receipt-row rendering.
- Not verified locally: TypeScript, lint, and the test suites run only in CI. The PostgreSQL `pinServerFile` and `listReceipts` implementations follow the existing `commitAttempt` and `listReceiptsForOrder` patterns by hand; they are exercised only by the in-memory implementations in tests, not against a live database.
