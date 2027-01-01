# Structured evidence after assessment

## Scope

Synthetic use only. This check covers completed structured assessments. It preserves earlier evaluations, decisions, whole-assessment holds and the existing PDF, patient-link, dispute and correction rules. It grants no clinical approval.

## When guidance is current

Start with the newest evaluation of a report. If its evidence fails any check, keep it in history and do not promote an older evaluation.

1. Compare laboratory revision numbers within the same organization, patient, laboratory and series. A higher stored revision retires earlier guidance even before independent review of the new findings.
2. For each revision in the series, an identical upload alone leaves eligibility unchanged. Different file hashes or different parsed laboratory reports create a conflict. Only the latest resolution for the exact set of source IDs counts. It must choose a source. At the assessed revision it must choose the source of this evaluation. This also protects an amendment when a new source invalidates a previous choice on its predecessor.
3. Compare the sorted effective resolution IDs for the series with `binding.sourceResolutionIds`. A changed choice, a new choice of the same source or a newly disputed set requires reassessment. The field is omitted for uncontested series to preserve existing evaluation identities. A prior assessment that lacks the resolution IDs required today is historical. No historical records are rewritten.
4. Require the latest review of every finding on the assessed revision to be accepted. Compare the exact sorted review IDs with `binding.reviewIds`. A later acceptance has a new ID and requires reassessment.

A source-conflict hold records the disputed sets and effective resolution IDs in `binding.sourceConflicts` when present. This distinguishes renewed conflicts with the same hold code and preserves retries of an unchanged assessment.

## Concurrent changes

Current reads and clinician decision writes use the same PostgreSQL predicate. Writes check again after acquiring the tenant ledger lock. If a change commits first, a new decision fails with HTTP 409 and `decision-basis-unavailable`. Its row and event roll back together. If a decision commits first, the later change preserves it in history. An identical retry returns the recorded entry. A retry with changed content is refused.

## Local evidence

The synthetic PostgreSQL 16 and Moto S3 HTTP tests reproduced HTTP 201 for a new decision after an amendment, a held or rejected finding, and a change to `keep-held` or `none-usable`. They also reproduced a conflicting assessment remaining current and a renewed conflict returning an old hold.

`apps/backend/test/synthetic-assessment.e2e-spec.ts` exercises the current list, genomic profile, undecided queue, history, both commit orders for review and resolution changes, independent reassessment and ledger verification. It also covers identical uploads, re-selection, additional conflicting sources, predecessor conflicts, unchanged retries and unrelated series on the same chart. `apps/backend/test/evaluation-structured-source.e2e-spec.ts` covers a missing review binding.

## Limits

The check starts when a structured revision is stored. An upload awaiting patient verification has no stored revision yet. Open pages update on their existing refresh paths. Stale submissions are checked on the server. This change does not reconcile identifiers across charts, change clinical rules or authorize real-patient use.
