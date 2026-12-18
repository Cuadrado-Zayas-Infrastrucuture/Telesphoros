# Five LOINC codes in the lab-result readers meant something else

Date: 2026-12-18

The FHIR and HL7 v2 result readers used five LOINC codes for things LOINC does not use them for. The worst was `53037-8`, clinical significance: a value of "Pathogenic" was stored as the laboratory's metabolizer phenotype. A real copy number, sent under `82155-3`, was held as unknown. The tests passed because their fixtures had the same wrong codes. Nothing live was affected: both channels are synthetic only.

Star-allele diplotypes now use `84413-4`, the metabolizer phenotype `53040-2`, the copy number `82155-3` and the method `81304-8`. A message that uses one of the five old codes holds. Each code in `PGX_LOINC_CODES` carries its published name, confirmed in the US National Library of Medicine's LOINC service on this date, because loinc.org refuses automated reading.

Receipts already stored keep the codes they were stored with. Codes for one gene's phenotype, such as `79715-9` for CYP2D6, and for transporter function still hold.
