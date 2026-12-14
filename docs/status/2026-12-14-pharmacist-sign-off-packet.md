# Pharmacist sign-off packet landed (F5–F7, F11, F12, F22, F23, F26, F6)

Date: 2026-12-14

## Summary

Jan signed the first-use review's pharmacist sign-off packet on 2026-12-14; this slice lands that wording verbatim. Nothing unsigned
ships, and no clinical logic changed.

- **F6, signing and governance:** every glossary entry (20 existing, 7 new), every help article, and the fixed refusal sentence are now
  `signed` by Jan, Founder / Pharmacist, 2026-12-14. One pharmacist's signature signs (the packet's governance resolution): the schema
  rule, the frontend model-eligibility rule, and the AI help lane's signed check all move from two signers to one. Signed articles now
  satisfy the help lane's signed-article gate; the lane itself still needs its environment switch. The local two-pharmacist signing
  workbench and spec 050's Spanish clinical rule (R7) are untouched.
- **F5, Strength:** new signed glossary entry (Strong/Moderate/Optional/No recommendation); the word Strength on a result row opens it.
- **F7, Held:** one signed definition replaces both the glossary entry and the held-results article, reviewer-action hedge retained.
- **F11, decision form:** the signed question line (with the gene and phenotype the guidance rests on where the caller has them, signed
  fallback otherwise) and all five signed option glosses, shown before a choice. No write-back capability exists to bind the
  no-prescription-change clause to, so the signed sentence ships as written.
- **F12, pipeline nouns:** signed Report, Assessment (the whole check), Evaluation (one timestamped run), and Result entries.
  Knowledge/Engine stay in Technical details, not the glossary.
- **F22, could not be evaluated:** signed glossary entry, and the abstained reason sentence replaced with the signed replacement;
  reviewer action unchanged.
- **F23, not resolved:** signed glossary entry; gene cards read "Not resolved" (opening the entry) over the signed subline.
- **F26, SBAR:** the default next-steps line is the signed wording.
- Glossary edits G3 (already exact), G5 (points to Strength), G18 (poor/no function); help edits H2 and H12 (single-pharmacist
  wording). Spanish rows stay blank: nothing is machine translated.
