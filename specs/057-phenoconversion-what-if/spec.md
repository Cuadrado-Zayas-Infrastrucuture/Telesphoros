# Spec 057 — Interactive Phenoconversion What-If Simulator

Status: Approved slice plan (`Slice 1` backend + schema in progress; `Slice 2` frontend What-if sandbox tab follow-up)
Date: 2026-12-01

## 1. Purpose

In polypharmacy pharmacogenomics consults, clinicians frequently need to evaluate combined regimen changes — stopping one or more active inhibitor/inducer medications and/or starting one or more candidate medications — before making a recommendation. Spec 057 adds a strictly read-only, ephemeral **What-If Modifier Sandbox** built directly on Spec 044 (`GET /patients/:id/genomic-profile`) and Spec 045 (`GENE_MODIFIERS`):

1. Bounded, RxCUI-only read-only query parameters (`?addRxcui=...&stopRxcui=...`) on `GET /patients/:id/genomic-profile`.
2. A pure `simulation` diff projection inside `buildGenomicProfile()` comparing baseline vs. hypothetical modifier notices (`addedNotices`, `removedNotices`, `remainingNotices`) per gene and per medication without mutating baseline profile fields.
3. A 4th accessible tab (`What-if sandbox`) in `GenomicProfileBody` (Slice 2) allowing clinicians to toggle simulated stops, add up to 5 candidate drugs via `DrugPicker`, inspect before-vs-in-scenario diffs, and copy a clearly stamped hypothetical summary.

## 2. Non-Negotiable Safety Boundaries

1. **Strict Spec 045 Step-1 boundary (zero phenotype shifting):** The simulator operates exclusively on factual strong/moderate inhibitor and inducer notices from loaded `GENE_MODIFIERS`. It **never** shifts a genotype-derived phenotype, never recomputes CPIC recommendations, never invokes `evaluate()` (`MD-6`, Spec 044 D6), and never lifts a clinical hold.
2. **Baseline immutability:** Baseline `genes`, `medications`, `check`, and `classComparisons` remain completely unchanged whenever a simulation query is supplied.
3. **100% read-only & ephemeral (`GP-7`, `PN-8`):** Simulating stops or additions writes zero rows to `patient_medications`, `evaluations`, or the ledger.
4. **RxCUI-only bounded inputs:** `addRxcui` accepts 1–5 unique valid RxNorm numeric IDs (`/^[1-9][0-9]*$/`); `stopRxcui` accepts 1–10 unique valid RxNorm numeric IDs. Synthetic IDs (`syn-rxcui-*`), duplicates, malformed values, or excess counts return `400`.
5. **Zero reassuring language (`PN-5`):** Neither API fields nor UI copy ever use `"safe"`, `"all clear"`, `"improved"`, `"resolved"`, `"no interaction"`, `"not affected"`, `"normal response"`, `"OK"`, `"preferred"`, `"best"`, or `"none"`.
6. **Hold & unverified-link isolation (`GP-2`):** Unverified patient links (`awaitingLinkReview`), retracted/rejected evaluations, and stopped medications remain strictly excluded.

## 3. Slice Breakdown

- **Slice 1 (this branch):** `specs/057-phenoconversion-what-if/spec.md`, `genomicProfileQuerySchema` (`addRxcui` / `stopRxcui`) and `genomicSimulationSchema` in `@telesphoros/shared-types`, pure `simulationOf(...)` in `buildGenomicProfile()`, service wiring, and unit + route tests.
- **Slice 2:** 4th tab (`What-if sandbox`) in `GenomicProfileBody`, `GenomicWhatIfSandbox.tsx`, `GenomicWhatIfDiff.tsx`, deterministic `formatWhatIfBasis` clipboard copy, Vitest + `vitest-axe` + wording guards, and Playwright browser coverage.
