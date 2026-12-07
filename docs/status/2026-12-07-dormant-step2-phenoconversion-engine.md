# Dormant Step-2 Deterministic Phenoconversion Shifting Engine

Date: 2026-12-07

## Summary

Added the standalone, dormant Step-2 deterministic phenoconversion shifting engine in `@telesphoros/cpic-schema`, intentionally unwired from the live recommendation engine and Spec 057 Step-1 notices pending clinical and regulatory sign-off.

- **Step-2 Engine (`packages/cpic-schema/src/phenoconversion.ts`):** Added `phenoconversionModifierRuleSchema`, `activeOrRecentMedicationSchema`, `evaluateModifierWashout`, and `computeEffectivePhenotype` supporting non-stacking worst-case activity-score multipliers, post-discontinuation washout kinetics (e.g., fluoxetine 35-day norfluoxetine tail), discrete shift maps for non-AS genes (e.g., *CYP2C19*), fail-closed `held-conflict` on simultaneous inhibitor + inducer, exclusion of `disputed` rules, and `high-copy-saturation` uncertainty flagging for *CYP2D6* UM (`AS >= 3.0`).
- **Synthetic Verification (`packages/cpic-schema/src/phenoconversion.test.ts`):** Added 8 unit tests covering strong/moderate inhibitors, worst-case precedence, washout window boundaries, inhibitor+inducer conflict holds, disputed rule exclusion, UM saturation flagging, and discrete *CYP2C19* shifting.
