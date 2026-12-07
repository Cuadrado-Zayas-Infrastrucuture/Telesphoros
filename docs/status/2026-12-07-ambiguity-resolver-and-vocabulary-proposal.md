# Ambiguity-to-Action Resolver Contract & Frozen Vocabulary Amendment Proposal

Date: 2026-12-07

## Summary

Added the pure, fail-closed Ambiguity-to-Action Resolver in `@telesphoros/cpic-schema` without modifying the frozen `REASON_CODES` vocabulary, paired with a formal pharmacist wording review proposal for the two new hold codes.

- **Ambiguity-to-Action Resolver (`packages/cpic-schema/src/ambiguity-resolver.ts`):** Added `resolveAmbiguousDiplotypes` and `ActionEquivalenceKey` to suppress hold noise (`resolved-by-action-equivalence`) only when 100% of candidate diplotypes resolve to a `verified` cell with the exact same prescribing action, while failing closed (`held-divergent-action`, `held-candidate-blocked`, `held-invalid-candidates`) whenever actions diverge or any candidate is disputed/unverified/held.
- **Frozen Vocabulary Proposal (`docs/design/plans/vocabulary-amendment-ambiguity-and-phenoconversion.md`):** Documented exact draft messages, reviewer actions, precedence slots, and downstream pinning checklist (`apps/ai-service`, `apps/backend`, `apps/frontend`) for `ambiguous-diplotype-divergent-action` and `phenoconversion-conflict` pending two-pharmacist sign-off.
- **Synthetic Verification (`packages/cpic-schema/src/ambiguity-resolver.test.ts`):** Added 4 unit tests covering action-equivalent suppression, divergent-action hold escalation, disputed-cell fail-closed blocking, and invalid/overflow candidate sets.
