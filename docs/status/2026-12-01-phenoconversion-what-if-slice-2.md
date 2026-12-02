# Spec 057 Slice 2: interactive phenoconversion what-if sandbox UI

Date: 2026-12-01

Completes Slice 2 (final slice) of the approved Interactive Phenoconversion What-If Simulator (`specs/057-phenoconversion-what-if/spec.md`) on `apps/frontend`:
- **4th accessible tab (`GenomicProfileBody.tsx`):** adds *What-if sandbox* to the Genomic Profile WAI-ARIA `tablist` alongside *Medications & checks*, *By clinical class*, and *By gene & panel coverage*.
- **Read-only sandbox client (`genomicProfile.ts`):** adds `readGenomicProfileSimulation()` calling `GET /patients/:id/genomic-profile?addRxcui=...&stopRxcui=...` with `AbortController` and strict Zod response validation.
- **What-if sandbox & diff UI (`GenomicWhatIfSandbox.tsx`, `GenomicWhatIfDiff.tsx`, `genomicProfileWords.ts`, `pgxBasisText.ts`):** lets clinicians toggle simulated stops on current medications, add up to 5 candidate drugs via `DrugPicker`, inspect Before → In-Scenario diffs (`addedNotices`, `removedNotices` in neutral styling, `remainingNotices`), reset cleanly, and copy a deterministic hypothetical summary stamped `"Hypothetical scenario — not saved. Based on FDA strong/moderate modifier list only. Not approved for clinical use."`
- **Verification & browser checks (`GenomicProfileSection.test.tsx`, `e2e/genomic-profile.spec.ts`):** adds Vitest interactive/a11y/anti-reassurance tests and extends the Playwright genomic-profile suite to verify *What-if sandbox* layout and zero WCAG A/AA violations.

No backend route, database migration, dependency, Spanish text, branding policy hash, or CI configuration changed in this slice.
