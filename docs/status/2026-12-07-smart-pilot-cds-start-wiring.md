# Opt-in CDS Hooks wiring in smart-pilot start harness and boundary docs (EHR Slice E4)

Date: 2026-12-07

Wired the isolated synthetic CDS Hooks 2.0 router into the standalone `packages/smart-pilot` harness behind an opt-in private config file and documented the boundary:

- Extracted `createPilotApp` and `loadOptionalCdsResolver` in `packages/smart-pilot/src/pilot-app.ts`, enforcing private (`0o600`, `(mode & 0o077) === 0`) file permissions on `openemr/.runtime/cds-resolver.json` before reading credentials.
- Updated `packages/smart-pilot/src/start.ts` to mount `createCdsHooksRouter` only when `cds-resolver.json` is present while preserving `NODE_ENV=production` refusal and strictly `GET`-only `/auth/fhir/pilot/*` routes (`405 read_only_pilot`).
- Updated `docs/fhir-cds-hooks.md` with the synthetic CDS Hooks 2.0 rehearsal boundary and added tests in `packages/smart-pilot/test/cds-start-wiring.test.js`.

No production `apps/backend` routes, database migrations, or `knowledge/cpic/` files changed; all tests use synthetic fixtures only.
