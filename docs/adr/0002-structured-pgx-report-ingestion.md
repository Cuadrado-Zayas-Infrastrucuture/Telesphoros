# 0002. Structured PGx report ingestion over PDF parsing

- **Status:** accepted, 2026-12-13 (founder sign-off by Jan, per lab-intake foundation decision D1, 2026-12-13; proposed 2026-12-01).
- **Scope:** how Telesphoros ingests pharmacogenomic (PGx) laboratory reports into canonical structured revisions for deterministic evaluation.

## Context

PDF is a visual presentation format, not a clinical data exchange format. Extracting discrete genetic findings from laboratory PDFs is brittle across layout revisions, multi-page tables, footnotes (such as "Not Tested" or "Indeterminate" qualifiers), and structural-variant notation.

Using probabilistic or vision-LLM extraction to read clinical PDFs introduces unacceptable patient-safety risk (silent allele misreads or missed exclusions) and conflicts with Telesphoros's clinical-safety boundary: missing, unsupported, or contradictory evidence must end in a hold, never a guess. At the same time, real-world clinical partners vary widely in technical maturity—from modern EHRs and partner PGx labs to clinics that only receive faxed or emailed PDFs.

## Decision

Telesphoros standardizes on **one canonical structured JSON report contract** ([`packages/shared-types`](../../packages/shared-types/src/report.ts) and [`packages/cpic-schema`](../../packages/cpic-schema/src/index.ts)) as the single input to deterministic phenotype and recommendation evaluation. External laboratory inputs are converted into **structured revisions** only through thin, deterministic, fail-closed adapters—never through unsupervised AI/LLM PDF parsing.

Ingestion channels are prioritized in four tiers:

1. **Direct partner-lab JSON or XML feeds (near term):** Ingest signed structured payloads exported from partner PGx laboratories through per-lab deterministic adapters that validate against the canonical schema and hold on any unknown gene, allele format, or missing provenance.
2. **HL7 v2 `ORU^R01` discrete `OBX` segments (near term):** For hospitals and clinics connected via interface engines, ingest LOINC-coded discrete `OBX` findings alongside the immutable PDF report file kept for audit. Per-lab `OBX` mappings remain strictly allowlisted and fail closed on unrecognized segments.
3. **HL7 FHIR Genomics Reporting IG (medium term, EHR-native):** Expand the FHIR `DiagnosticReport` and `Observation` mapping prototyped in [`tests/smart-pilot`](../../tests/smart-pilot/src/pgx-fhir.ts) so EHR integrations can exchange discrete PGx findings directly using standard terminologies (HGNC, PharmVar, LOINC, SNOMED CT).
4. **Guided structured clinician entry with PDF audit attachment (fallback):** When a clinic only has a PDF from an unintegrated laboratory, a clinician enters discrete findings through a constrained PharmVar/CPIC-validated form while storing the original PDF report file unchanged in versioned S3 Object Lock storage as audit evidence.

**Boundary on PDF captures and AI:**
- LLMs and vision models are prohibited from extracting genotypes, diplotypes, or phenotypes from clinical PDFs.
- Where the gated PDF capture path ([`docs/lab-report-reader.md`](../lab-report-reader.md)) is used, it remains strictly deterministic and requires explicit reviewer capture acceptance before evaluation; it is not the primary scaling path for new laboratory integrations.

## Consequences

- **One evaluation boundary:** Downstream phenotype/recommendation engines, structured revisions, and ledger records stay decoupled from laboratory transport formats.
- **Explicit clinical holds:** Any adapter encountering malformed payloads, unmapped alleles, conflicting calls, or missing laboratory metadata records a hold rather than inferring values.
- **Per-adapter specifications:** Each ingestion adapter (partner JSON/XML, HL7 v2 `ORU^R01`, FHIR Genomics Reporting IG, guided structured entry) will be specified and delivered in its own feature slice under `specs/` with synthetic conformance fixtures and clinical review before production use.

## Alternatives considered

- **LLM / vision-model PDF extraction.** Rejected. Probabilistic extraction cannot guarantee zero silent allele hallucinations, breaks determinism, and fails Telesphoros's clinical-hold invariant.
- **Building a universal custom PDF parser across laboratories.** Rejected. Maintaining layout-specific parsers for every PGx vendor is high-maintenance and fragile compared to consuming the structured data laboratories already generate upstream of their PDFs.
- **Raw `VCF` / `gVCF` ingestion (e.g., PharmCAT) as the initial channel.** Deferred. Calling star alleles and copy-number variants (such as `CYP2D6`) from raw variant files introduces phasing, reference-build, and regulatory (CLIA/CAP/FDA) responsibilities better suited to a later phase after discrete lab-call ingestion is established.
