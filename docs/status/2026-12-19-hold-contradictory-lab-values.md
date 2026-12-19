# Laboratory messages with contradictory or inexact values are held

Date: 2026-12-19

Both result readers (FHIR and HL7 v2) could accept a message as `ready` after dropping or overwriting a value in it. The worst case: a result
naming two genes was filed under the last one. They now hold, with the existing hold reasons, when:

- one result states two different genes, genotypes, phenotypes or copy numbers, or two variants with no genotype; with two genes, the result
  is filed under neither;
- two results for one gene state different phenotypes;
- a copy number is not one exact count from 0 to 20 (`>=3`, `3+`, `2.6`), or differs from the copies in the genotype;
- a FHIR component has no LOINC code;
- an HL7 v2 message has no report time.

A value sent twice is still accepted. A laboratory that reports `>=3` copies holds until the next schema version can store an inexact count.
Stored receipts and the schema do not change. Synthetic data only.
