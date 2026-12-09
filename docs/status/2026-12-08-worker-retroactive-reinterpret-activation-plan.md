# Activation Plan: Migration 0082 & Worker Registration for pgx.retroactive-reinterpret (Dry-Run)

Date: 2026-12-08

## Summary

Documented the database migration (`0082_pgx_retroactive_reinterpret_dry_run.{up,down}.sql`), least-privilege `telesphoros_jobs` `SECURITY DEFINER` RPC contract, `PgJobData` wiring, and PostgreSQL 16 acceptance test matrix required to activate the dormant `pgx.retroactive-reinterpret` dry-run worker consumer (PR #627).

- **Activation Plan (`docs/design/plans/worker-retroactive-reinterpretation-activation-plan.md`):** Mirrors migration `0081_lab_orders_tat_sweep` with strictly read-only privileges on `evaluations`, `public.job_held` tenant scoping, Spec 061 base-knowledge parity, and a 5-point PostgreSQL 16 acceptance checklist.
