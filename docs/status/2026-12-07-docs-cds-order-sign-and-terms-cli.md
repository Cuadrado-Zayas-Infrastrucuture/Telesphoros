# Docs sync: CDS Hooks `order-sign` phenoconversion boundary and Spec 020 E2 `tenant-use-terms` CLI

Date: 2026-12-07

## Summary
- Updated `docs/fhir-cds-hooks.md` to document `POST /cds-services/telesphoros-pgx-order-sign`, cross-patient `prefetch.medications` `422` refusal, and deterministic non-inferential Zone K `geneModifiers` phenoconversion notice cards shipped in PR #608 (EHR Slice E4b).
- Updated `docs/database.md` (`use_grants` / `tenant_use_terms` row) to document the Spec 020 E2 operator-only CLI (`node dist/db/cli.js tenant-use-terms record|list`, PR #611) while noting that the four patient use-eligibility records remain writer-free outside tests until counsel clears E3.
