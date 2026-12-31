# Clinical-context-required hold reason

Date: 2026-12-30

## Summary

Added the `clinical-context-required` reason code (under `outcome = 'held'`, fail-closed, no wording or citation) to distinguish guidelines and Schema 1.5 rows whose applicability requires unsupplied clinical context from genuine missing phenotype cells (`knowledge-gap`), and excluded context-only holds from the actionable Held Results queue and operations held-result counts.

## Changes

- **Frozen vocabulary & docs**: Added `clinical-context-required` to `packages/cpic-schema/src/vocabulary.ts`, `docs/design/outcomes-and-reason-codes.md` (with founder pharmacist wording sign-off), `apps/ai-service/src/fallback.ts`, and `apps/frontend/src/lib/resultEvidence.ts` (`about: 'assessment'`).
- **Database migration (`0087_clinical_context_required_reason.{up,down}.sql`, `compat: breaking`)**: Extended `evaluation_results_reason`, `evaluation_results_shape`, and `evaluation_gene_states_reason` CHECK constraints to allow `clinical-context-required`, with a non-superuser FORCE RLS down guard refusing revert while any stored result carries the code. Documented in `docs/database.md`.
- **Deterministic engine**: Updated `apps/backend/src/services/recommendation-engine/recommendation-engine.ts` to emit `clinical-context-required` when required genes are clean (or matched by a `no-result` row) and matching failed solely because required guideline `context` or row `whenPredicates` fields were not supplied. Gene problems still take precedence, supplied-but-unmatched context values stay `knowledge-gap`, and ambiguous multi-matches stay `knowledge-gap`.
- **CDS Hooks alignment**: Updated `packages/fhir-utils/src/fhir/cds-hooks-order-select.ts` context-required hold card to report `clinical-context-required`.
- **Held queue & operations counts**: Excluded `clinical-context-required` from the `held=true` list filter and `heldResults` operations counts in `apps/backend/src/storage/postgres/ledger-records.repository.ts`, and from `holdsOf()` in `apps/frontend/src/lib/heldResults.ts`, so context-gated medicines wait for prescribing-time context without flooding lab/pharmacist hold queues while still displaying as `held` on the medicine itself.
