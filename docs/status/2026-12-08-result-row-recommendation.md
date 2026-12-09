# Result row: recommendation and strength

Date: 2026-12-08

## Summary

UI-review #5 / friendliness-review user item #5: a stored-result row showed drug, outcome and phenotype only, so scanning a list meant opening each result to read its recommendation. The row now surfaces it.

- **Row (`apps/frontend/src/components/patients/StoredResult.tsx`):** a closed row for a current result with a `shown` outcome shows the first line of the stored recommendation plus its strength, on its own line, truncated to one visual line. An open row shows nothing extra — its detail already shows the full wording — a folded (not current) row shows nothing, so wording never reads as current guidance, and a no-guidance outcome shows nothing extra beyond the "No guidance — do not infer" marker it already carries. The citation stays in the expanded detail; it does not fit a one-line row. No clinical logic, outcome, phenotype or detail content changed.
- **Tests (`apps/frontend/src/components/patients/ResultsList.test.tsx`):** two new tests (a closed row shows the first line and the strength while the open row shows the full wording once; a no-published-recommendation shows no row line even with stored wording). The 22-drug and linked-result tests are updated where they asserted a closed row's text is absent, and now assert exactly one detail stays open via the technical-details count.
