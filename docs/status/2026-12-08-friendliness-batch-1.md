# Friendliness batch 1: worklist, decision checklist, drug-check copy, first-PR docs

Date: 2026-12-08

## Summary

Friendliness-review batch 1: three user-facing fixes and two documentation fixes, no clinical-logic change.

- **Worklist (`apps/frontend/src/pages/WorklistPage.tsx`):** Held results (with Knowledge updates and Lab orders) no longer stay hidden until Follow-ups settle. Every section renders in place from the start — heading and loading line — and fills in when its own read lands, so a late answer above never pushes a section below it down the page. The 8-second backstop existed only to bound the hiding, so it is gone with the hiding. `HomeFollowups`' now-unused `onSettled` callback is left in place for a later cleanup.
- **Decision checklist (`apps/frontend/src/components/patients/DecisionPanel.tsx`, `DecisionForm.tsx`):** a saved decision shows one checklist — "1. Decision saved. 2. Follow-up: not requested / scheduling started / not yet scheduled / not available here" — replacing the two separate status lines. The "Schedule linked follow-up" action lives in the checklist while it is shown, so there is only ever one such button; where follow-ups cannot be recorded here there is none. The form's helper now numbers the steps to match. The two-step save itself is unchanged.
- **Drug check (`apps/frontend/src/components/patients/DrugPicker.tsx`):** a no-match now reads "No matching drugs in the checked list — this check covers the bundled drug list", and the help line under the field says the check covers the bundled drug list only. Wording only; the string is a literal in the component, not a word-table string, so no LS3 row was needed.
- **Docs (`docs/start-here.md`, `CONTRIBUTING.md`):** start-here §3 points at the fixture-backed product walkthrough as the clinical path and states plainly that the full `demo:review` flow is not runnable from the public checkout (reader captures are not in this repository). CONTRIBUTING documents the one-file test commands and adds a "first PR" checklist naming the three guard traps (LS3 rows, branding policy, status fragment).
- **Tests:** new M2 worklist test (held results present while follow-ups hang), four new decision-checklist tests, one new DrugPicker no-match test; the PatientMedications assertion on the old no-match string is updated.
