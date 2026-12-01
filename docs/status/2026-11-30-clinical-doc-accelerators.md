# UI polish slice 4: clinical documentation accelerators and T0 grounded AI spec

Date: 2026-11-30

Fourth and final founder-approved UI slice, accelerating pharmacist and prescriber chart documentation with 100% deterministic verified PGx basis tools, structured Help citation provenance, and a scoped specification for future T0 AI documentation helpers:
- **Deterministic PGx basis formatter (`pgxBasisText.ts`):** formats verified gene values, quoted CPIC recommendations, fixed hold reasons, citations, phenoconversion notices, and `"Not approved for clinical use."` with zero LLM involvement and zero reassuring phrasing.
- ***Copy verified PGx basis* on medication rows (`GenomicCheckRow.tsx`):** adds a compact copy button alongside *Why, and the evidence* with inline `Check` + *Copied* confirmation and an `sr-only role="status"` screen-reader announcement.
- ***Insert verified PGx basis* on clinician decisions (`DecisionForm.tsx`, `DecisionPanel.tsx`):** allows clinicians to insert the verified PGx basis summary into the *Decision note* field with one click, appending cleanly if the clinician already began typing and respecting the 1,000-character limit.
- **Expandable Help citation pill (`HelpQuote.tsx`):** adds a *Source details (Draft/Reviewed)* pill revealing structured article/glossary provenance (source type, ID, screens) while keeping the clinical draft/signer foot always visible.
- **T0 Grounded AI Documentation Assist specification (`specs/055-t0-documentation-assist/spec.md`):** documents future `apps/ai-service` consult-note and counseling-summary drafting boundaries, deterministic grounding/hold-preservation verifiers, offline eval thresholds, and AWS BAA + two-pharmacist sign-off gates.

No backend route, database migration, clinical logic, dependency, Spanish text, or CI configuration changed.
