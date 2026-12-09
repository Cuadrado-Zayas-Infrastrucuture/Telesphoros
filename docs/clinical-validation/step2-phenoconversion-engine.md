# Step-2 Deterministic Phenoconversion Shifting Engine (Draft Validation Note)

**Status:** Draft for two-pharmacist & regulatory review — **dormant** (`packages/cpic-schema/src/phenoconversion.ts`, merged in PR #614). **Not wired** into the live recommendation engine or Spec 045/057 Step-1 phenoconversion notices; clinical hold and Spec 057 zero-shifting invariants remain unchanged until explicit founder sign-off and `PHENOCONVERSION_SHIFT_ENABLED` activation.

## Clinical Claims & Fail-Closed Invariants

1. **Verified rules only.** `computeEffectivePhenotype` evaluates only modifier rules with `verificationState === 'verified'`. Any `disputed` rule is excluded and never shifts a phenotype.
2. **Non-stacking worst-case inhibitor precedence.** When multiple active inhibitors target the same activity-score gene (e.g., *CYP2D6* strong inhibitor `× 0.0` alongside moderate inhibitor `× 0.5`), the engine applies `Math.min(...multipliers)` rather than stacking or extrapolating below `0.0`.
3. **Post-discontinuation washout kinetics.** `evaluateModifierWashout` treats a recently stopped medication as an active residual modifier whenever elapsed days since `stoppedAt` are strictly less than `rule.washoutWindowDays` (e.g., fluoxetine/norfluoxetine 35-day window), stamping `residualWashoutUntil` in `appliedModifiers` so clinicians can independently verify why a discontinued drug still shifts enzyme activity.
4. **Opposing modifier conflict fails closed.** When a patient has simultaneous active (or in-washout) strong/moderate **inhibitor** and **inducer** medications targeting the same gene (e.g., *CYP2C19* omeprazole + rifampin), net enzymatic direction is clinically indeterminate. The engine refuses to guess and returns `status: 'held-conflict'` with `effectivePhenotype: null`.
5. **High-copy ultrarapid metabolizer saturation flag.** When `baselineActivityScore >= 3.0` (e.g., *CYP2D6* `*1x3/*1`) is combined with a strong inhibitor, the engine surfaces `uncertaintyFlag: 'high-copy-saturation'` so a pharmacist reviews competitive-inhibition saturation rather than relying blindly on a `0.0` multiplier.
6. **Baseline immutability (FDA 2026 Criterion 4).** Every return payload preserves `baselinePhenotype` and `baselineActivityScore` verbatim alongside `effectivePhenotype`, `effectiveActivityScore`, and `appliedModifiers[]` (with `evidenceCitation`) so the prescribing clinician can independently review the transformation.
7. **Unmapped scores/phenotypes fail closed.** If a shifted activity score falls outside the gene's defined ranges, or a discrete shift map lacks an entry for `baselinePhenotype`, the engine returns `status: 'held-unmapped'` with `effectivePhenotype: null`.

## Synthetic Test Evidence

All evidence uses synthetic inputs (`packages/cpic-schema/src/phenoconversion.test.ts`, 8 passing unit tests):
- Strong *CYP2D6* inhibitor (`bupropion`, `× 0.0`): NM (`AS 2.0`) → Functional PM (`AS 0.0`), baseline preserved.
- Moderate *CYP2D6* inhibitor (`duloxetine`, `× 0.5`): NM (`AS 2.0`) → Functional IM (`AS 1.0`).
- Multiple concurrent inhibitors (`bupropion` + `duloxetine`): worst-case `0.0` precedence, both modifiers cited.
- Washout boundary (`fluoxetine`, 35 days): stopped 14 days prior → shifted with `residualWashoutUntil`; stopped 48 days prior → `unchanged`.
- Opposing modifiers (*CYP2C19* `omeprazole` + `rifampin`): `held-conflict`, `effectivePhenotype: null`.
- Disputed modifier rule: ignored (`unchanged`).
- High-copy UM (`AS 3.0` + strong inhibitor): flags `high-copy-saturation`.
- Non-AS discrete shift (*CYP2C19* NM + `omeprazole`): shifted to Functional PM.

## Not Covered & Open Clinical / Regulatory Decisions

- **Multiplier & washout curation:** Exact clinical multipliers (e.g., Cicali et al. 2021 vs. FDA DDI table) and per-drug `washoutWindowDays` must be independently authored and dual-signed by two pharmacists before any production modifier table is loaded.
- **FDA 2026 Non-Device CDS boundary:** Counsel and clinical leadership must confirm whether automated phenotype shifting (`PHENOCONVERSION_SHIFT_ENABLED`) remains inside 21st Century Cures Act § 3060 Criterion 3–4 when surfaced alongside verbatim baseline genotype and modifier citations.
- **Frozen vocabulary dependency:** Wiring `held-conflict` into live evaluations requires sign-off on `phenoconversion-conflict` in `docs/design/plans/vocabulary-amendment-ambiguity-and-phenoconversion.md`.

## Pharmacist Sign-Off

- [ ] **Founder (PharmD):** ________________________  Date: ____________
- [ ] **Co-founder (PharmD):** _____________________  Date: ____________
- [ ] **Regulatory / FDA Criterion 3–4 Review:** _____  Date: ____________
