# Spec 056 Slice 2: genomic profile view switcher and gene & panel coverage view

Date: 2026-12-01

Implements Slice 2 of Spec 056 (`specs/056-therapeutic-class-matrix/spec.md`) on the patient's Genomic Profile screen:
- **Accessible view switcher (`GenomicProfileBody.tsx`):** adds a keyboard-navigable WAI-ARIA `tablist` (`ArrowLeft`, `ArrowRight`, `Home`, `End`) toggling between *Medications & checks* (default, unchanged) and *By gene & panel coverage*.
- **Pure gene & panel coverage builder (`genomicGeneCoverage.ts`):** groups confirmed gene states (`resolved`, `conflict`, `not-resolved`) and `not-tested` genes required by active medications or active `classComparisons` peers alongside every referencing medication and evaluated peer drug.
- **Gene & Panel Coverage UI (`GenomicGeneCoverageView.tsx`, `genomicProfileWords.ts`):** adds a 4-count *Panel coverage summary* strip and per-gene coverage cards using semantic design tokens, `GlossaryTerm` links, and `GenomicContextNotices`, with zero reassuring wording.

No backend route, database migration, dependency, Spanish text, or CI configuration changed in this slice; `By clinical class` comparison matrix UI remains cleanly scoped for Slice 3.
