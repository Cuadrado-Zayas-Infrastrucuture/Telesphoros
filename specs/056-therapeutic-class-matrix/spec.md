# Spec 056 — Therapeutic Class Comparison Matrix & Genomic Profile View Switcher

Status: Approved slice plan (`Slice 1` merged via PR #534; `Slice 2` merged via PR #538; `Slice 3` By clinical class comparison matrix in review)
Date: 2026-12-01

## 1. Purpose

When a patient's genomic profile flags a current medication as **Held** or **Guidance to review**, clinicians need to inspect peer medications in the same therapeutic class side by side without guessing or testing alternatives one-by-one. Spec 056 adds:

1. A curated, RxCUI-keyed **Therapeutic Class Catalog** in `@telesphoros/shared-types` linking clinical classes (for example, *Antiplatelets (P2Y12 inhibitors)*, *SSRIs*, *TCAs*, *Statins*, *Proton pump inhibitors*, *Opioids*, *NSAIDs*, *Thiopurines*, *Fluoropyrimidines*) to canonical RxNorm ingredient (`IN`) entries from `BUNDLED_DRUG_LIST`.
2. A read-only `classComparisons` projection inside `GET /patients/:id/genomic-profile` built strictly from **already-stored verified evaluations** (`buildGenomicProfile`), active patient medications, and loaded gene modifier lists — with zero engine execution and zero writes (`MD-6`, Spec 044 D6).
3. A three-mode accessible View Switcher (`Medications & checks` | `By clinical class` | `By gene & panel coverage`) on the patient's Genomic Profile screen (Slices 2–3).

## 2. Non-Negotiable Safety Boundaries

1. **RxCUI-only matching (`D3`):** Medications and class peers match evaluated results and gene modifier lists exclusively by exact RxNorm `rxcui`, never by free-text drug name.
2. **Zero engine execution on read (`D6`, `MD-6`):** `GET /patients/:id/genomic-profile` never runs `evaluate()`, never writes rows, and never evaluates un-evaluated peer drugs on the fly. If a peer drug does not appear in any stored evaluation's `results`, its entry reports `evaluatedInStoredReports: false` (`check: null`) rather than inventing or falling back to a result.
3. **Hold & unverified-link isolation (`GP-2`):** Evaluations in `awaitingLinkReview` (unverified second-person patient link), retracted/superseded evaluations, and rejected evaluations never contribute to `classComparisons`.
4. **Zero reassurance or prescribing steering:** Status labels remain strictly `review`, `held`, `no-recommendation`, and `no-guideline-loaded` (plus `evaluatedInStoredReports: false`). Neither the API nor UI ranks peers "best to worst", labels any peer `"safe"`, `"preferred"`, `"all clear"`, or `"OK"`, or conflates `no-guideline-loaded` / `Not tested` with absence of risk.
5. **Phenoconversion visibility (`Spec 045`):** Each evaluated peer carries `contextNotices` (patient's active inhibitors/inducers affecting the peer's genes) and `candidateNotices` (the peer itself modifying genes relied upon by the patient's current medications).

## 3. Slice Breakdown

- **Slice 1 (this branch):** `specs/056-therapeutic-class-matrix/spec.md`, `therapeutic-classes` schema + curated catalog in `@telesphoros/shared-types`, `classComparisons` pure builder projection + strict DTO schema (`genomicProfileDtoSchema`), unit + builder + service + controller verification.
- **Slice 2:** Accessible 3-tab View Switcher (`Medications & checks` | `By clinical class` | `By gene & panel coverage`) + Gene & Panel Coverage cross-reference view in `apps/frontend`.
- **Slice 3:** `By clinical class` comparison matrix UI in `apps/frontend`, modifier collision indicators, `Not tested` gap indicators, `formatCheckBasis` clipboard copy integration, Playwright synthetic flow, and wording-ban regression guards.
