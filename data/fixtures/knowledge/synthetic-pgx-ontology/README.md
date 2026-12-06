# Synthetic PGx Ontology Pack (Schema 1.4)

Synthetic, non-clinical pharmacogenomics knowledge fixture set exercising Schema `1.4` features:
- `copyNumberSupport` (`linear` activity score multiplier on `CYP2D6`)
- `allele-carrier` mapping (`HLA-B` `*57:01`)
- `quantitative-activity` mapping (`G6PD` enzyme activity in `U/g Hb`)
- Clinical `context` disambiguation (`clopidogrel` for `PCI / ACS` vs `Stroke / TIA`)
- Cell-level verification gating (`omeprazole` contains an `unverified` cell whose wording must remain hidden)

All identifiers use `syn-hgnc-*`, `syn-pharmvar-*`, and `syn-rxcui-*` prefixes (`synthetic: true`, `review.status: "unreviewed"`). Not for clinical use.
