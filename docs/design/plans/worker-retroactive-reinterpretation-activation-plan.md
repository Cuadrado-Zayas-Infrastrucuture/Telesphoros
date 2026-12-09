# Activation Plan: Migration 0082 & Worker Registration for `pgx.retroactive-reinterpret` (Dry-Run)

**Status:** Plan only — awaiting founder review & PostgreSQL 16 integration test execution before applying migration `0082`.  
**Date:** 2026-12-08  
**Prerequisites Already Merged on `main`:**
- PR #612: Dormant `pgxRetroactiveReinterpret` job definition, `classifyReinterpretationDiff`, and `buildReinterpretationDetectedIssue` (`packages/jobs/src/definitions.ts`, `reinterpretation.ts`).
- PR #627: Dormant dry-run worker consumer `pgxRetroactiveReinterpretDryRunJob` (`apps/worker/src/handlers/pgx-retroactive-reinterpret.ts`, `deps.ts`).

---

## 1. Proposed Migration `0082_pgx_retroactive_reinterpret_dry_run.{up,down}.sql`

Follows the exact `telesphoros_jobs` `SECURITY DEFINER` + `public.job_held(...)` tenant-isolation pattern established in `0081_lab_orders_tat_sweep.up.sql`, with **strictly read-only** privileges (zero `INSERT`/`UPDATE`/`DELETE` on `evaluations` or `ledger_events`):

### Up Migration Outline
1. Grant `SELECT` only (never `INSERT`/`UPDATE`/`DELETE`) on `public.evaluations` and `public.evaluation_corrections` to `telesphoros_jobs` with a read-only RLS policy scoped inside the `SECURITY DEFINER` function.
2. Create `job_pgx_reinterpretation_candidates(p_job uuid, p_worker text, p_target_knowledge_set_id text, p_limit integer DEFAULT 100)`:
   - Calls `SELECT * INTO h FROM public.job_held(p_job, p_worker, ARRAY['pgx.retroactive-reinterpret']);` so the database refuses any call unless the job is running, held by `p_worker`, and of type `pgx.retroactive-reinterpret`.
   - Returns bounded (`LEAST(GREATEST(p_limit, 1), 250)`) current, non-retracted evaluations in `h.tenant_id` where `base_knowledge_set_id <> p_target_knowledge_set_id` (preserving Spec 061 base-knowledge parity so overlay disputes never falsely trigger re-interpretation).
3. `REVOKE ALL ON FUNCTION job_pgx_reinterpretation_candidates(...) FROM PUBLIC;`
4. `GRANT EXECUTE ON FUNCTION job_pgx_reinterpretation_candidates(...) TO telesphoros_worker;`
5. **No `job_schedules` row in Phase 1:** Dry-run jobs are enqueued explicitly per signed knowledge release (never polling every minute when knowledge has not changed).

### Down Migration Outline
- Revoke `EXECUTE` from `telesphoros_worker`, `DROP FUNCTION job_pgx_reinterpretation_candidates(...)`, and drop the read-only `telesphoros_jobs` policy/grant cleanly.

---

## 2. Worker Wiring (`apps/worker`)

1. **`apps/worker/src/job-data.ts` (`PgJobData`):** Implement `loadReinterpretationCandidates(jobId, workerId, targetKnowledgeSetId)` calling `SELECT * FROM public.job_pgx_reinterpretation_candidates($1, $2, $3, 100)` using parameterized SQL only.
2. **`apps/worker/src/main.ts`:** Register `pgxRetroactiveReinterpretDryRunJob(deps)` behind an explicit opt-in flag (`WORKER_PGX_REINTERPRET_DRY_RUN=yes`, default off) while `dryRun: false` remains hard-refused (`JobError('dry-run-only', false)`).
3. **Boundary Pin Preservation:** `apps/worker/src/boundaries.test.ts` continues enforcing zero SQL and zero clinical table names in `apps/worker/src/handlers/`.

---

## 3. Required PostgreSQL 16 Acceptance Tests Before Activation

Before marking the activation PR ready for merge, run `TEST_STORAGE=postgres` and `apps/worker/test/pgx-retroactive-reinterpret.pg.test.ts` proving:
1. **Clean migration & rollback:** `0082.up.sql` applies and `0082.down.sql` rolls back cleanly (`migration-history.pg-spec.ts`).
2. **Forced tenant isolation:** A claimed job for Tenant A never sees Tenant B's stale evaluations; an unclaimed or wrong-type job is refused by `job_held`.
3. **Retracted & dispute-overlay parity:** Retracted evaluations are excluded; evaluations with an active dispute overlay on the same `base_knowledge_set_id` are not falsely flagged.
4. **Least privilege:** `telesphoros_worker` can `EXECUTE job_pgx_reinterpretation_candidates(...)` and cannot `INSERT`/`UPDATE`/`DELETE` on `evaluations` or `ledger_events`.
5. **Zero-mutation dry-run:** Running `pgxRetroactiveReinterpretDryRunJob` against real PostgreSQL leaves `evaluations` and `ledger_events` row counts unchanged.
