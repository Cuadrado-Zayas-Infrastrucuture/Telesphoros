# Proposal: Frozen Vocabulary Amendment for Ambiguity Resolution & Step-2 Phenoconversion

**Status:** Proposed for pharmacist wording review (founder + co-founder sign-off required before amending `packages/cpic-schema/src/vocabulary.ts` and `docs/design/outcomes-and-reason-codes.md`)  
**Date:** 2026-12-07  
**Related Code:** `packages/cpic-schema/src/ambiguity-resolver.ts`, `packages/cpic-schema/src/vocabulary.ts`, `docs/design/outcomes-and-reason-codes.md`

## Purpose

The frozen engine vocabulary (`REASON_CODES` in `packages/cpic-schema/src/vocabulary.ts`) is pinned across:
1. `docs/design/outcomes-and-reason-codes.md` (and `packages/cpic-schema/src/cpic-schema.test.ts`),
2. `apps/backend/src/services/recommendation-engine/clinical-scenarios.spec.ts`,
3. `apps/ai-service/test/fallback.test.ts` (`FALLBACK_TEXT`), and
4. `apps/frontend/src/components/AssessmentResult.test.tsx`.

Before wiring the Ambiguity-to-Action Resolver (`resolveAmbiguousDiplotypes`) and Step-2 phenoconversion shifting into the recommendation engine, two new `held` reason codes require pharmacist review of their exact fixed messages and reviewer actions.

## Proposed Reason Codes (Draft — Not Yet Active)

| Proposed Code | Outcome | Proposed Plain Message (Fixed Text) | Proposed Reviewer Action (Fixed Text) | Proposed Precedence Slot |
| :--- | :---: | :--- | :--- | :--- |
| `ambiguous-diplotype-divergent-action` | `held` | The report lists multiple possible allele combinations for this gene that lead to different guideline recommendations. | Request confirmatory phasing or copy-number testing from the lab, or have a pharmacist review the candidate combinations before prescribing. | After `malformed-diplotype`, before `allele-not-in-definitions` |
| `phenoconversion-conflict` | `held` | Active medications include both an inhibitor and an inducer for this gene, so the combined effect on enzyme activity cannot be determined automatically. | Have a pharmacist review the active medication regimen and baseline genotype before prescribing. | After `no-gene-definition`, before `gene-absent` |

## Zero-Reassurance & Safety Check

- Neither message embeds raw report text, diplotype strings, or drug names.
- Neither message uses reassurance language (`safe`, `all clear`, `normal`, `OK`, `preferred`, `resolved`).
- Both map strictly to `held` (no guideline wording leaked while held).

## Sign-Off Checklist (Required Before Amending `vocabulary.ts`)

- [ ] Founder (PharmD) wording review & approval
- [ ] Co-founder (PharmD) wording review & approval
- [ ] Add matching `FALLBACK_TEXT` entries in `apps/ai-service`
- [ ] Add clinical scenario fixtures in `apps/backend/src/services/recommendation-engine/clinical-scenarios.spec.ts`
- [ ] Update `docs/design/outcomes-and-reason-codes.md` and `packages/cpic-schema/src/vocabulary.ts` together in one PR
