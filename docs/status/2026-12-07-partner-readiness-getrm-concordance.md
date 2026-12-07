# Partner Adapter Readiness Specification & Coriell GeT-RM Concordance Evaluator

Date: 2026-12-07

## Summary

Added the Pillar 3 partner readiness specification for Thermo Fisher (Wave 1) and Illumina (Wave 2) alongside a pure, deterministic Coriell GeT-RM concordance evaluator in `@telesphoros/fhir-utils`.

- **Partner Readiness Spec (`docs/design/partner-adapter-readiness.md`):** Documented sequenced Wave 1 (Thermo Fisher OpenArray 158 + CopyCaller/AlleleTyper) vs. Wave 2 (Illumina DRAGEN PGx + Cyrius) strategy, strict FDA 2026 Criterion 1 signal-vs-discrete ingestion firewall, R&D/bioinformatics technical asks, BD co-selling value proposition, and GeT-RM concordance acceptance gates.
- **Deterministic Concordance Evaluator (`packages/fhir-utils/src/partner-concordance.ts`):** Added `getRmReferenceCaseSchema`, `vendorAdapterObservationSchema`, and `evaluateGetRmConcordance` scoring exact matches, unphased candidate-set matches, silent `*1/*1` assumed-reference false negatives, *CYP2D6* structural hybrid misses, no-calls, and discordant calls with a fail-closed `partnerReadinessGate: 'PASS' | 'FAIL'`.
- **Synthetic Verification (`packages/fhir-utils/test/partner-concordance.test.ts`):** Added 3 unit tests validating Illumina DRAGEN exact concordance, Thermo Fisher 3-probe unphased duplication candidate matching, and fail-closed rejection on Exon 9-only *CYP2D6* hybrid misses and unassayed *CYP2C9* `*8` silent `*1/*1` false negatives.
