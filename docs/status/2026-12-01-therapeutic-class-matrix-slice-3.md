# Spec 056 Slice 3: By clinical class comparison matrix UI and 3-mode view switcher

Date: 2026-12-01

Completes Slice 3 of Spec 056 (`specs/056-therapeutic-class-matrix/spec.md`) on the patient's Genomic Profile screen:
- **3-mode accessible view switcher (`GenomicProfileBody.tsx`):** adds *By clinical class* between *Medications & checks* and *By gene & panel coverage* with full WAI-ARIA `tablist` keyboard navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
- **Clinical Class Comparison Matrix (`GenomicClassMatrix.tsx`, `GenomicClassPeerRow.tsx`, `genomicProfileWords.ts`):** prioritizes classes containing the patient's current medications with attention counts (`held` / `to review`), provides an expandable *Explore other clinical classes* selector, compares peer drugs deterministically with current medications first and peers alphabetically, highlights `Not evaluated in stored reports` and `Not tested` gene gaps explicitly, renders Spec 045 `contextNotices` and `candidateNotices`, and integrates expandable evidence + deterministic *Copy verified PGx basis* clipboard summaries.
- **Browser & accessibility coverage (`GenomicProfileSection.test.tsx`, `e2e/genomic-profile.spec.ts`):** adds Vitest unit/a11y/anti-reassurance coverage and extends the Playwright genomic-profile browser suite to verify both new tabs at desktop/mobile widths with zero WCAG A/AA violations.

No backend route, database migration, dependency, Spanish text, branding policy hash, or CI configuration changed in this slice.
