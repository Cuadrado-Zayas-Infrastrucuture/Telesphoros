# 0003. Data and serialization formats across system boundaries

- **Status:** proposed, 2027-01-02 (pending founder sign-off).
- **Scope:** wire, storage, clinical-knowledge, and analytical serialization formats across Telesphoros's external clinical interfaces, PostgreSQL transactional store, Zone K ontology, and future governed research layer.

## Context

As Telesphoros scales from early clinic deployments to health-system integrations and longitudinal outcomes research, serialization choices come up repeatedly—most recently whether compact binary encodings such as CBOR (RFC 8949) should replace JSON for pharmacogenomic (PGx) reports or internal storage.

Trying to force one serialization format onto every boundary creates avoidable failure modes:

- **External clinical exchange is standards-locked.** Laboratories, EHRs, and interface engines speak HL7 FHIR R4 JSON, CDS Hooks 2.0 JSON, and HL7 v2 (`ORU^R01`). Binary formats add translation cost without reducing real-world payload size meaningfully once HTTP/2 and `gzip`/`zstd` transport compression are applied.
- **Transactional clinical records need SQL integrity and human-inspectable audit trails.** PGx reports and evaluations are typically a few kilobytes. Storing opaque binary blobs (`bytea`) in PostgreSQL forfeits typed constraints, indexing, SQL migrations, and readable regulatory inspection, while non-canonical binary encodings introduce subtle signature and hash mismatches.
- **Longitudinal cohort analytics have the opposite bottleneck.** Neither row-oriented JSON nor CBOR scales cleanly to cohort queries across hundreds of thousands to millions of patient treatment courses.

Building on [ADR 0002](0002-structured-pgx-report-ingestion.md), Telesphoros keeps **one canonical semantic model** (versioned contracts keyed by RxNorm `rxcui`, HGNC `hgncId`, LOINC, SNOMED CT, ICD-10, and UCUM units) and matches the serialization format to each system boundary.

## Decision

Each boundary uses the format suited to its interoperability, auditability, and scaling constraints:

1. **External clinical and partner boundaries — JSON (FHIR R4 / CDS Hooks 2.0), NDJSON (bulk), and HL7 v2:**
   - Standardize interactive clinical APIs and partner ingestion on **JSON** ([`packages/shared-types`](../../packages/shared-types/src/report.ts), [FHIR and CDS Hooks](../fhir-cds-hooks.md)) alongside **HL7 v2 `ORU^R01`** where required by hospital interface engines.
   - Use **NDJSON (Newline-Delimited JSON)** for future FHIR Bulk Data (`$export`) and large health-system batch syncs so payloads stream line-by-line in constant memory.
   - Rely on standard transport compression (`gzip`/`zstd` over HTTPS) rather than custom binary wire formats.

2. **Core transactional store and audit ledger — Typed PostgreSQL columns, `jsonb` evidence snapshots, and deterministic canonical JSON (SHA-256):**
   - Store hot query, join, constraint, and cohort keys as **first-class typed SQL columns** in PostgreSQL ([database guide](../database.md))—such as patient IDs, `rxcui`, `hgnc_id`, gene/phenotype states, outcomes, reason codes, and future treatment-course dosing, indication, and observation fields. Do not trap fields that require filtering, joins, foreign keys, or aggregation inside untyped `jsonb` blobs.
   - Use PostgreSQL `jsonb` and immutable S3 objects (`zstd`-compressed originals when archived) for verbatim evidence snapshots, provenance, and citations.
   - Keep cryptographic hashing, ledger chaining, and release signing on **deterministic canonical JSON + SHA-256**, preserving human-auditable clinical and regulatory review without binary canonicalization edge cases.

3. **Clinical knowledge and ontology (`knowledge/cpic/` and Zone K) — Versioned JSON (`schemaVersion: 1.5`):**
   - Keep compiled and curated clinical knowledge files in **versioned JSON** ([`packages/cpic-schema`](../../packages/cpic-schema/src/index.ts), [CPIC integration](../cpic-integration.md)).
   - Even at 10x current guideline volume (CPIC, DPWG, FDA PGx tables, and phenoconversion modifiers), the ontology remains a few megabytes, loads in milliseconds, diffs cleanly in Git for two-curator clinical review, and projects cleanly into PostgreSQL `knowledge_assertions`.

4. **Future longitudinal research cohorts and governed analytics — Apache Parquet (`zstd`) on S3:**
   - Do not run large-scale longitudinal cohort analytics directly on JSON, CBOR, or transactional OLTP rows.
   - Once governed secondary-use eligibility, treatment courses, and longitudinal outcome observations are approved and enabled, project eligible de-identified facts into **Apache Parquet** (`zstd`-compressed) on S3 (optionally organized as **Apache Iceberg** tables for reproducible `as-of` cohort snapshots and mappable to OMOP CDM when required by research partners).
   - Parquet provides strict typed schemas, columnar compression (typically 5–10x smaller than JSON/CBOR), predicate pushdown, and native reads from DuckDB, AWS Athena, Polars, Spark, and Python without impacting clinical OLTP workloads.

5. **Narrow edge exceptions (only when explicitly required):**
   - **Physical QR PGx wallet cards:** **CBOR/COSE** (or SMART Health Cards deflated JWS) is permitted strictly as a **derived transport encoding** for printed QR payloads to reduce QR code density—never as the source of truth or primary database storage format.
   - **Upstream raw sequencing (deferred per [ADR 0002](0002-structured-pgx-report-ingestion.md)):** If raw variant files are ever accepted in a future phase, store industry-standard **BCF or bgzipped VCF** in S3 and process them in an isolated bioinformatics stage that emits canonical structured JSON into the deterministic engine.

### Guardrails to prevent format drift

- **Terminology discipline over wire micro-optimization:** Every cross-boundary payload carries explicit `schemaVersion` and standard clinical identifiers (`rxcui`, `hgncId`, LOINC, SNOMED CT, UCUM).
- **No opaque binary blobs in clinical OLTP tables:** Do not store CBOR, Protobuf, or custom binary encodings in PostgreSQL columns that clinicians, auditors, or SQL migrations must inspect.
- **No secondary-use projection without governance:** Analytical Parquet exports remain strictly gated behind Telesphoros's existing provenance, consent/grant, withdrawal, restriction, and de-identification controls.

## Consequences

- **No premature serialization rewrites:** Current clinical APIs, FHIR/CDS Hooks adapters, PostgreSQL tables, ledger verification, and Zone K JSON artifacts remain aligned with healthcare standards and require no binary migration.
- **Clear schema discipline for upcoming V28.2+ models:** New clinical entities (such as treatment courses and longitudinal outcome observations) must promote queryable and cohort-defining attributes to typed PostgreSQL columns rather than burying them in `jsonb`.
- **Clean scaling path for commercialization:** When governed research cohorts open, analytics scale horizontally on columnar Parquet/Iceberg in S3 without adding read load to clinical PostgreSQL.
- **Separate specs before implementation:** Any future NDJSON bulk export, Parquet/Iceberg analytical pipeline, or QR wallet-card encoding will be specified and clinically/legally reviewed in its own slice under `specs/`.

## Alternatives considered

- **Adopting CBOR for PGx reports and internal APIs.** Rejected. Clinical labs and EHRs do not exchange CBOR; PGx payloads are small enough that HTTP compression outperforms raw CBOR byte savings; PostgreSQL loses native `jsonb` inspection and indexing; and RFC 8949 allows multiple binary encodings for equivalent values unless strict deterministic CBOR is enforced everywhere. Reserved only as an optional derived QR-card transport encoding.
- **Protocol Buffers or Avro inside the clinical transactional store.** Rejected. Adds schema-registry and code-generation overhead on small clinical payloads while turning database audit records into opaque binary blobs.
- **Storing evolving clinical facts exclusively inside `jsonb`.** Rejected. Weakens relational integrity, complicates clinical cohort denominators, and forces fragile JSON path queries at scale.
- **Running multi-clinic longitudinal research queries over JSON/NDJSON or directly against transactional PostgreSQL.** Rejected. Row-oriented JSON lacks columnar compression and predicate pushdown, while analytical scans against OLTP tables risk clinical latency regressions.
