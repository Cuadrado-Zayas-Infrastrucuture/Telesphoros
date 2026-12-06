-- MVP Slice 3 down: removes scheduled TAT sweep job, SQL functions, and pgx_lab_orders TAT/report bridge columns added in 0081.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

SET LOCAL ROLE telesphoros_jobs;
DELETE FROM job_schedules WHERE type = 'lab-orders.tat-sweep';
DROP FUNCTION IF EXISTS job_lab_orders_tat_sweep(uuid, text);
DROP FUNCTION IF EXISTS lab_orders_tat_sweep(text, timestamptz);
RESET ROLE;

DO $$
DECLARE
  owner_role name;
BEGIN
  SELECT pg_get_userbyid(c.relowner) INTO owner_role FROM pg_class c WHERE c.oid = 'public.pgx_lab_orders'::regclass;
  EXECUTE format('SET LOCAL ROLE %I', owner_role);
  EXECUTE 'DROP POLICY IF EXISTS pgx_lab_orders_jobs ON public.pgx_lab_orders';
  EXECUTE 'REVOKE SELECT, UPDATE ON public.pgx_lab_orders FROM telesphoros_jobs';
  RESET ROLE;
END
$$;

DROP INDEX IF EXISTS pgx_lab_orders_tat_open_idx;
ALTER TABLE pgx_lab_orders
  DROP CONSTRAINT IF EXISTS pgx_lab_orders_linked_report_fk,
  DROP COLUMN IF EXISTS tat_breached_at,
  DROP COLUMN IF EXISTS linked_report_id;
