# Isolated synthetic CDS Hooks 2.0 endpoints in smart-pilot (EHR Slice E1b)

Date: 2026-12-06

Added an isolated, loopback-only synthetic CDS Hooks 2.0 router (`createCdsHooksRouter` in `packages/smart-pilot/src/cds-hooks-router.ts`) backed by `@telesphoros/fhir-utils`:

- Added `GET /cds-services` discovery returning `CDS_HOOKS_ORDER_SELECT_SERVICE` with `Cache-Control: no-store` and strict security headers.
- Added `POST /cds-services/telesphoros-pgx-order-select` parsing `order-select` requests with `parseCdsHooksOrderSelectRequest`, resolving PGx guidance via an injected resolver, and returning deterministic `Card[]` with a `type: "smart"` deep link to `${origin}/smart/evidence`.
- Enforced strict refusal controls: refuses `NODE_ENV=production` and non-loopback origins; rejects invalid `Host` (`400`), disallowed HTTP methods (`405`), unknown hook IDs (`404`), malformed requests (`400`), oversized JSON payloads >128 KiB (`413`), cross-patient subject mismatches (`422`), and upstream resolver failures (`503`, without leaking error details).
- Preserved `createPilotRouter` read-only (`GET`-only) invariants untouched and added HTTP regression tests in `packages/smart-pilot/test/cds-hooks.test.js`.

No production `apps/backend` routes, database migrations, or `knowledge/cpic/` files changed; all tests use synthetic fixtures only.
