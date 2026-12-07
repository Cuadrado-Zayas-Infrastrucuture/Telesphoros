# Spec 020 E2: operator CLI for `tenant_use_terms`

Date: 2026-12-07

## Summary
- Added the operator-only CLI command `tenant-use-terms` (`record` and `list`) under `apps/backend/src/db/cli.ts` (`DATABASE_URL`, `telesphoros_app` role), backed by `apps/backend/src/use-eligibility/tenant-use-terms.ts`, `pg-tenant-use-terms-admin.ts`, and `tenant-use-terms-cli.ts`.
- Enforces migration `0063_use_eligibility` constraints client-side and in PostgreSQL (`agreement_ref`, `agreement_version`, `effective_until > effective_from`, Spec 020 E1 purpose/classification vocabularies, explicit `--de-identification true|false`), binds `app.current_tenant_id` and `app.current_actor` inside a transaction, and appends the `tenant-use-terms` ledger event via `appendEvent` as the final statement.
- Preserved Spec 020 isolation in `apps/backend/src/ledger/use-eligibility-no-writer.spec.ts`: `use_grants`, `use_grant_validations`, `use_withdrawals`, `use_restrictions`, `use_eligibility`, and `use_eligibility_lock` remain writer-free outside tests (E3 still waits on counsel), and `tenant_use_terms` has zero HTTP controllers, routes, or NestJS modules.
- Added unit tests (`src/use-eligibility/tenant-use-terms-cli.spec.ts`) and a PostgreSQL 16 integration test (`test/db/tenant-use-terms-cli.pg-spec.ts`).
