# ADR 0003: Data and serialization formats across system boundaries

Date: 2027-01-02

## Summary

Added proposed [ADR 0003](../adr/0003-data-and-serialization-formats.md) documenting Telesphoros's boundary-matched data and serialization format strategy (JSON/NDJSON/HL7 v2 at clinical interfaces, typed PostgreSQL columns + `jsonb` evidence snapshots + canonical JSON/SHA-256 for transactional storage and audit, versioned JSON for Zone K clinical knowledge, Apache Parquet on S3 for future governed cohort analytics, and CBOR/COSE restricted solely to optional derived QR wallet-card transport) and linked it from [docs/README.md](../README.md).
