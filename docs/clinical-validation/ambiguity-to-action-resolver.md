# Ambiguity-to-Action Resolver (Draft Validation Note)

**Status:** Draft for two-pharmacist review — **dormant** (`packages/cpic-schema/src/ambiguity-resolver.ts`, merged in PR #613). **Not wired** into the live recommendation engine; frozen `REASON_CODES` in `packages/cpic-schema/src/vocabulary.ts` remain untouched pending sign-off on `docs/design/plans/vocabulary-amendment-ambiguity-and-phenoconversion.md`.

## Clinical Claims & Fail-Closed Invariants

1. **Zero silent guessing on unphased or multi-candidate diplotypes.** When an upstream caller (e.g., Thermo Fisher `AlleleTyper` or Illumina `DRAGEN`) emits multiple candidate diplotypes (such as unphased *CYP2D6* duplications `["*1x2/*4", "*1/*4x2"]`), `resolveAmbiguousDiplotypes` evaluates every candidate deterministically rather than selecting the highest population-frequency allele.
2. **Strict Action Equivalence Key.** Hold noise is suppressed (`resolution: 'resolved-by-action-equivalence'`, `suppressedNoise: true`) **only** when 100% of candidate diplotypes resolve to a `verified` guideline cell with an identical 6-tuple `ActionEquivalenceKey`:
   - `outcome` (`shown` or `no-published-recommendation`)
   - `guidelineId`
   - `guidelineVersion`
   - `cpicStrength`
   - `canonicalActionCode`
   - `cellSha256` (exact verified cell wording + locator hash)
3. **Single blocked candidate holds the entire set.** If *any* candidate resolves to `held`, `abstained`, `no-guideline`, `disputed`, or `unverified` (or lacks an `ActionEquivalenceKey`), the resolver fails closed with `resolution: 'held-candidate-blocked'`, `outcome: 'held'`, and leaks **zero** recommendation wording.
4. **Divergent prescribing actions escalate to pharmacist triage.** If two or more candidates map to different `ActionEquivalenceKey` fingerprints (e.g., `USE_LABEL_DOSING` Strong vs. `USE_LABEL_DOSING_MONITOR` Moderate on codeine), the resolver returns `resolution: 'held-divergent-action'`, `outcome: 'held'`, with zero leaked wording.
5. **Bounded candidate sets.** Empty candidate arrays or sets exceeding 20 unique diplotypes fail closed immediately (`held-invalid-candidates`, `blockingReasonCode: 'malformed-diplotype'`) without invoking candidate evaluation.
6. **Full candidate audit trail (FDA 2026 Criterion 4).** Every resolution (whether noise-suppressed or held) returns `candidateCount` and `candidatesEvaluated[]` (`diplotype`, `effectivePhenotype`, `outcome`, `canonicalActionCode`, `cpicStrength`, `reasonCode`) so clinicians and reviewers can independently audit every evaluated branch.

## Synthetic Test Evidence

All evidence uses synthetic inputs (`packages/cpic-schema/src/ambiguity-resolver.test.ts`, 4 passing unit tests):
- Action-equivalent suppression (*CYP2C19* `["*2/*2", "*2/*3"]` on clopidogrel): both map to identical verified `AVOID_USE_ALTERNATIVE` Strong cell → `resolved-by-action-equivalence`, `suppressedNoise: true`.
- Divergent-action hold (*CYP2D6* `["*1x2/*4", "*1/*4x2"]` on codeine): NM Strong vs. IM Moderate → `held-divergent-action`, `outcome: 'held'`.
- Disputed-cell fail-closed: one candidate hits `verificationState: 'disputed'` → `held-candidate-blocked`, `blockingReasonCode: 'cell-disputed'`.
- Invalid/overflow sets (`[]` and 21 candidates): `held-invalid-candidates`, `blockingReasonCode: 'malformed-diplotype'`.

## Not Covered & Open Clinical Decisions

- **Frozen vocabulary amendment:** Wiring `held-divergent-action` into live recommendation outputs requires two-pharmacist approval of the fixed message and reviewer action for `ambiguous-diplotype-divergent-action` in `docs/design/plans/vocabulary-amendment-ambiguity-and-phenoconversion.md`.
- **Canonical action code curation:** Populating `canonicalActionCode` on signed CPIC guideline cells in Zone K must be reviewed alongside cell verification so two clinically distinct actions can never share a code.
- **Multi-gene Cartesian product:** For two-gene guidelines (e.g., *CYP2C9* + *VKORC1* or *CYP2D6* + *CYP2C19*), callers must cap the combined candidate Cartesian product at ≤ 20 before calling `resolveAmbiguousDiplotypes`, or hold directly as `malformed-diplotype`.

## Pharmacist Sign-Off

- [ ] **Founder (PharmD):** ________________________  Date: ____________
- [ ] **Co-founder (PharmD):** _____________________  Date: ____________
