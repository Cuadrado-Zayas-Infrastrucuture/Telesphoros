# Draft Clinical Validation Notes: Step-2 Phenoconversion & Ambiguity-to-Action Resolver

Date: 2026-12-08

## Summary

Added two draft clinical validation notes under `docs/clinical-validation/` for dual-pharmacist and regulatory review prior to wiring dormant Pillar 2 modules into live evaluation:

- **Step-2 Phenoconversion Validation (`docs/clinical-validation/step2-phenoconversion-engine.md`):** Documents clinical claims, fail-closed invariants (verified rules only, worst-case non-stacking inhibitor precedence, post-discontinuation washout kinetics, `held-conflict` on opposing modifiers, UM `high-copy-saturation` flag, FDA Criterion 4 baseline immutability), synthetic test evidence (`packages/cpic-schema/src/phenoconversion.test.ts`), and dual-pharmacist + regulatory sign-off checklist.
- **Ambiguity-to-Action Resolver Validation (`docs/clinical-validation/ambiguity-to-action-resolver.md`):** Documents strict 6-tuple `ActionEquivalenceKey` noise suppression, single-blocked-candidate fail-closed holds, divergent-action pharmacist escalation, candidate audit trail, synthetic test evidence (`packages/cpic-schema/src/ambiguity-resolver.test.ts`), and dual-pharmacist sign-off checklist.
