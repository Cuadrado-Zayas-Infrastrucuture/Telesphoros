# UI polish slice 3: contextual and bilingual documentation UX

Date: 2026-11-30

Third of four founder-approved UI slices, turning Telesphoros's in-app documentation into a contextual, session-persistent, bilingual-ready workflow without adding any AI surface or machine-translated Spanish:
- **Session-scoped in-memory Help history & explicit Clear (`HelpPanel.tsx`, `HelpButton.tsx`):** preserves the Help conversation across drawer close/reopen toggles within the active sign-in session (clearing draft text on close), adds an explicit *Clear conversation* button, and unmounts `HelpPanel` on sign-out so zero conversation state carries across accounts. Nothing is written to `localStorage`, `sessionStorage`, the URL, or the network.
- **Screen- and role-aware starter prompt chips (`helpCorpus.ts`, `HelpPanel.tsx`):** renders 2–3 clickable starter questions tailored to the current screen and caller role (for example, *What does a held result mean?*, *How does phenoconversion work?*, and *How do I check a drug before prescribing?* on the patient page for clinicians; admin-only prompts on Usage) that submit directly through `answerFor`.
- **Contextual *Learn why* triggers & Glossary → Help handoff (`helpEvents.ts`, `GenomicCheckRow.tsx`, `GenomicContextNotices.tsx`, `GenomicDecisionControl.tsx`, `GenomicGlossary.tsx`):** adds accessible *Learn why* links on held medication rows, phenoconversion notices, and disabled staging decision notices that open `HelpPanel` directly to `held-results`, `phenoconversion-notice`, and `recording-a-decision`, plus an *Ask Help about this* handoff inside `GenomicGlossary`.
- **Bilingual `useAppLanguage()` wiring & founder worksheet (`helpCorpus.ts`, `HelpAnswer.tsx`, `HelpQuote.tsx`, `GenomicGlossary.tsx`, `docs/design/spanish/help-and-glossary-worksheet.md`):** wires Help and Glossary to `useAppLanguage()`, preferring founder-authored Spanish entries in `HELP_ES` when published and falling back cleanly to English tagged `lang="en"` until authored. No machine-translated Spanish was committed.

No backend route, database migration, clinical logic, dependency, or CI configuration changed.
