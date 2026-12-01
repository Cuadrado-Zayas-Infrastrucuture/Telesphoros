# Spec 056 Slice 1: therapeutic class catalog and genomic profile class comparisons

Date: 2026-12-01

Implements Slice 1 of the approved Therapeutic Class Comparison Matrix (`specs/056-therapeutic-class-matrix/spec.md`) cleanly on the backend and shared contracts:
- **Specification (`specs/056-therapeutic-class-matrix/spec.md`):** documents RxCUI-only class matching, zero engine invocation on read (`MD-6`, Spec 044 D6), hold/unverified-link isolation (`GP-2`), phenoconversion visibility (`Spec 045`), and zero reassuring/ranking claims.
- **Curated therapeutic class catalog (`therapeutic-classes.ts`):** adds 9 high-volume CPIC clinical classes anchored to WHO ATC groupings and verified against bundled RxNorm IN entries (`rxcui`, `name`, Tall-Man `displayName`), with strict Zod validation and reassurance-wording guards.
- **Read-only `classComparisons` DTO projection (`genomic-profile.ts`, `genomic-profile.builder.ts`):** extends `genomicProfileDtoSchema` and pure `buildGenomicProfile()` to group active medications alongside peer alternatives strictly from stored usable evaluations, separating `evaluatedInStoredReports: false` (`check: null`) from stored outcomes and attaching Spec 045 `contextNotices` / `candidateNotices`.

No frontend component, database migration, dependency, Spanish text, or CI configuration changed in this slice.
