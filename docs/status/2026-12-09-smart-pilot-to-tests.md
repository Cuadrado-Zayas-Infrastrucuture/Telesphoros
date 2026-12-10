# Move smart-pilot out of packages/ into tests/ (audit C2)

Date: 2026-12-09

## Summary

Moved the standalone synthetic SMART-on-FHIR rehearsal `packages/smart-pilot/` to `tests/smart-pilot/` (overengineering audit finding C2), with no content deleted or simplified: all 71 files moved byte-identical, and only path references to the old location were updated.

- **Move (`packages/smart-pilot/` → `tests/smart-pilot/`):** all 71 files, including the three gzip fixtures (`test/fhir-ig/published/genomic-report.json.gz`, `test/fhir-ig/published/genotype.json.gz`, `test/fhir-r4/fhir.schema.json.gz`), whose decompressed bytes are SHA-256-pinned by `test/fhir-ig.test.js` and `test/fhir-r4/validate.js`.
- **Still a workspace package:** `pnpm-workspace.yaml` now globs `tests/*` (no other `tests/` directory has a `package.json`, so the only new member is smart-pilot) and `pnpm-lock.yaml` renames the importer to `tests/smart-pilot` with its workspace links re-pointed at `../../packages/fhir-utils` and `../../packages/shared-types`. The package name `@telesphoros/smart-pilot` and its scripts (`demo:smart*`, `test:ig`, `test:workflow`, `ehr:start`) are unchanged, so every `pnpm --filter @telesphoros/smart-pilot …` call keeps working.
- **Verification:** no production code imports it — checked by repo-wide search plus reads of the root `package.json`, `pnpm-workspace.yaml`, every `apps/*/src` importer surface and the backend test importers. The only importers are backend tests (`stored-pgx-preview.pg-spec.ts`, `profile-independent.spec.ts`, `openemr.workflow.ts`), the frontend branding check, and CI (`test:ig` in `ci.yml`).
- **Not done:** no file's content was deleted or simplified; `apps/ai-service` untouched; the status-fragment system untouched; historical records (`docs/status/`, `docs/verification/`, specs, ADRs) keep the links of their own date. Local typecheck/lint/tests were not run; CI is the verification.
