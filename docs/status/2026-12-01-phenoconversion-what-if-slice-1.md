# Spec 057 Slice 1: phenoconversion what-if simulation schema and read-only backend diff projection

Date: 2026-12-01

Implements Slice 1 of the approved Interactive Phenoconversion What-If Simulator (`specs/057-phenoconversion-what-if/spec.md`) on shared contracts and backend:
- **Specification (`specs/057-phenoconversion-what-if/spec.md`):** documents strict Spec 045 Step-1 non-shifting boundaries, baseline immutability, zero writes (`GP-7`, `PN-8`), bounded RxCUI-only query params, and zero reassuring wording (`PN-5`).
- **Strict Query & DTO Schemas (`genomic-profile.ts`, `genomic-profile.test.ts`):** adds bounded comma-separated `addRxcui` (1–5) and `stopRxcui` (1–10) RxNorm parameters on `genomicProfileQuerySchema` and strict `genomicSimulationSchema` (`geneDiffs`, `medicationDiffs`) on `genomicProfileDtoSchema`.
- **Pure Builder & Service Wiring (`genomic-profile.builder.ts`, `genomic-profile.service.ts`):** computes `addedNotices`, `removedNotices`, and `remainingNotices` per gene and medication strictly from stored usable evaluations and loaded `GENE_MODIFIERS` without mutating baseline `genes`, `medications`, or `classComparisons` and without invoking `evaluate()`.

No frontend component, database migration, dependency, Spanish text, or CI configuration changed in this slice.
