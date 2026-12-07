# Dormant PGx Retroactive Re-Interpretation Job Definition & Provenance Alert Contract

Date: 2026-12-07

## Summary

Added the dormant `pgx.retroactive-reinterpret` job contract, deterministic ontology/manifest diff classifier, cryptographic provenance stamp schema, and FHIR R4 `DetectedIssue` alert builder in `@telesphoros/jobs`.

- **Dormant Job Definition (`packages/jobs/src/definitions.ts`):** Added `pgxRetroactiveReinterpret` (`type: 'pgx.retroactive-reinterpret'`, strict SHA-256 payload, `dryRun: true` default), intentionally excluded from `PRODUCTION_JOBS` until founder review and migration sign-off.
- **Deterministic Diff & Provenance (`packages/jobs/src/reinterpretation.ts`):** Added `reinterpretationProvenanceStampSchema` (`cpicVersion`, `ontologyHash`, `manifestHash`, `modifierSetHash`, `priorRecordId`, `reinterpretedAt`, `materialChangeType`), `classifyReinterpretationDiff` (never auto-lifting holds), and `buildReinterpretationDetectedIssue` (emitting audit-stamped FHIR R4 `DetectedIssue` alerts only on material clinical changes and returning `null` when unchanged).
- **Synthetic Verification (`packages/jobs/src/reinterpretation.test.ts`):** Added 8 unit tests covering dormant registration isolation, payload validation, all diff transitions, zero-noise suppression, and provenance-stamped FHIR `DetectedIssue` output.
