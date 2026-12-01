# ADR 0002: Structured PGx report ingestion over PDF parsing

Date: 2026-12-01

Added `docs/adr/0002-structured-pgx-report-ingestion.md` (status: proposed) and linked it from `docs/README.md`, recording the architectural decision to standardize on one canonical structured JSON contract fed by deterministic adapters (partner-lab JSON/XML, HL7 v2 `ORU^R01` discrete `OBX`, HL7 FHIR Genomics Reporting IG, and guided structured clinician entry with PDF stored as audit evidence) while prohibiting unsupervised LLM/vision PDF extraction.
