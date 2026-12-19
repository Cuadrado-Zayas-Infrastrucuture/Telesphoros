# Laboratory messages no longer lose content silently, and long notes are read

Date: 2026-12-19

Seven faults in the two result readers (FHIR and HL7 v2), found while listing which field each reader takes from where:

| Before | Now |
| --- | --- |
| A note over 300 characters, or more than 30 notes, made the reader fail with an error, so nothing was recorded | Notes up to 4,000 characters, 100 of them, are read. Anything longer is held on its order with the reason |
| A FHIR result in the payload but not listed by the report was ignored, and the report could be `ready` with a gene missing | Held |
| Two notes with different PharmVar versions: the first was kept | Held |
| A PharmVar version in the main note of a FHIR report was not read, so a bound assay manifest's version was recorded instead | Read |
| Two different assay methods: one was kept | Held |
| An HL7 v2 variant or copy number was stored with the genotype code | Stored with the code the laboratory sent |
| A FHIR PDF sent only as a link was ignored; so was an unreadable PDF in either channel | Held |

`pgx-ingestion-1.0` and `1.1` keep their fields; only the limits on notes are wider, so stored receipts still read. A file received before this
change and sent again can be read differently now, and then gets a new receipt, or is held if its order already has the earlier reading.

Not changed: a FHIR attachment that is not a PDF is still ignored. Synthetic data only.
