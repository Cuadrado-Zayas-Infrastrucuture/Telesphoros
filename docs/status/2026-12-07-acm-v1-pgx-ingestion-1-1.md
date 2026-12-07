# Assay Coverage Manifest (ACM v1.0) & pgx-ingestion-1.1 Handoff Contract

Date: 2026-12-07

## Summary

Added the public Assay Coverage Manifest (`acm-1.0`) JSON Schema and Zod 4 validation contract, alongside backwards-compatible `pgx-ingestion-1.1` handoff schemas and deterministic manifest binding in `@telesphoros/fhir-utils`.

- **Public JSON Schema:** Added `packages/fhir-utils/schemas/assay-coverage-manifest-1.0.schema.json` (Draft 2020-12) covering commercial kit metadata, targeted `rsID` and GRCh38/GRCh37 loci, *CYP2D6* 3-region CNV probes (Intron 2, Intron 6, Exon 9), structural hybrid capabilities, reference-call semantics, and ancestry-stratified residual false-negative risk.
- **Pure Validation & Fail-Closed Binding:** Added `packages/fhir-utils/src/assay-coverage-manifest.ts` (`assayCoverageManifestSchema`, `computeAssayManifestSha256`, `verifyAssayManifestIntegrity`, `isCyp2d6HybridDetectionDegraded`, `lookupResidualFalseNegativeRisk`, and `bindIngestionResultToAssayManifest`).
- **Backwards-Compatible `pgx-ingestion-1.1`:** Extended `packages/fhir-utils/src/contracts.ts` and `packages/fhir-utils/src/terminology.ts` with `pgx-ingestion-1.1` (`manifestId`, `manifestSha256`, `referenceCertainty`, `cnvRegionCounts`, `hybridDetectionDegraded`, `residualRisk`) and four ACM ingestion hold reason codes (`assay-manifest-mismatch`, `assay-manifest-tampered`, `assay-tier1-locus-dropout`, `assay-structural-hybrid-unresolvable`) without modifying `pgx-ingestion-1.0`.
- **Synthetic Verification:** Added 7 synthetic unit tests in `packages/fhir-utils/test/assay-coverage-manifest.test.ts` covering Thermo Fisher TaqMan OpenArray 158-assay (+ CopyCaller 3-region CNV vs. Exon 9-only degradation) and Illumina DRAGEN PGx WGS (+ Cyrius), tamper detection, GRCh37/GRCh38 mismatch, Tier-1 locus dropout, and `confirmed-reference` vs. `assumed-reference-not-assayed` classification.
