# Spec 060: Deterministic Prescriber SBAR Consult Summary & Printable Patient PGx Wallet Card

Date: 2026-12-02

## What changed

- **Specification (`specs/060-sbar-consult-and-wallet-card/spec.md`):** Documented the deterministic, zero-LLM export contract for whole-patient SBAR consult notes and printable patient PGx wallet cards over `GenomicProfileDto`.
- **Deterministic formatters & draft wording (`apps/frontend/src/lib/pgxExportText.ts`, `pgxExportWords.ts`):** Added `formatSbarConsultSummary()`, `formatPatientWalletText()`, `formatSbarGeneLine()`, and `formatWalletGeneLine()` preserving verbatim CPIC wording, citations, holds, conflicts, `knowledgeChanged` notices, awaiting-link-review counts, and FDA strong/moderate modifier notices with zero reassurance terms.
- **UI components (`apps/frontend/src/components/patients/GenomicConsultExportPanel.tsx`, `PatientPgxWalletCard.tsx`, `GenomicProfileBody.tsx`):** Added a read-only *Consult & wallet card* collapsible toggle in `GenomicProfileBody` rendering the paste-ready SBAR consult summary (with one-click copy and live-region announcement) and the printable `PatientPgxWalletCard` (with copy + `window.print()`).
- **Tests & E2E (`pgxExportText.test.ts`, `GenomicConsultExportPanel.test.tsx`, `apps/frontend/e2e/genomic-profile.spec.ts`):** Added red-first Vitest coverage for SBAR & wallet formatting, holds/conflicts, unloaded modifiers, clipboard copy, print trigger, zero reassurance wording, and `vitest-axe` zero violations, plus Playwright E2E layout and WCAG A/AA checks.
