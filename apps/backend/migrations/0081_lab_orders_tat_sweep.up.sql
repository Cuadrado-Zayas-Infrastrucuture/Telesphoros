-- compat: breaking
-- Labelled breaking only because REVOKE ALL ... FROM PUBLIC is restricted in expand lint; the columns, index, functions, and schedule row are additive.
-- MVP Slice 3: Add linked_report_id and tat_breached_at tracking to pgx_lab_orders plus the scheduled worker TAT breach sweep (`lab-orders.tat-sweep`).
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE pgx_lab_orders
  ADD COLUMN IF NOT EXISTS linked_report_id uuid,
  ADD COLUMN IF NOT EXISTS tat_breached_at timestamptz,
  ADD CONSTRAINT pgx_lab_orders_linked_report_fk FOREIGN KEY (linked_report_id, tenant_id) REFERENCES reports (id, tenant_id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS pgx_lab_orders_tat_open_idx
  ON pgx_lab_orders (tenant_id, status, tat_breached_at, submitted_at)
  WHERE status IN ('submitted', 'specimen-received', 'in-progress') AND resulted_at IS NULL;

DO $$
DECLARE
  owner_role name;
BEGIN
  SELECT pg_get_userbyid(c.relowner) INTO owner_role FROM pg_class c WHERE c.oid = 'public.pgx_lab_orders'::regclass;
  EXECUTE format('SET LOCAL ROLE %I', owner_role);
  EXECUTE 'GRANT SELECT, UPDATE ON public.pgx_lab_orders TO telesphoros_jobs';
  EXECUTE $p$CREATE POLICY pgx_lab_orders_jobs ON public.pgx_lab_orders FOR ALL TO telesphoros_jobs
    USING (tenant_id = current_setting('app.current_tenant_id', true))
    WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true))$p$;
  RESET ROLE;
END
$$;

GRANT CREATE ON SCHEMA public TO telesphoros_jobs;
SET LOCAL ROLE telesphoros_jobs;

CREATE FUNCTION lab_orders_tat_sweep(p_tenant text, p_now timestamptz DEFAULT now())
RETURNS TABLE (breached_count integer, breached_order_ids uuid[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS
$$
DECLARE
  v_ids uuid[];
BEGIN
  PERFORM set_config('app.current_tenant_id', p_tenant, true);
  WITH overdue AS (
    SELECT o.id
      FROM public.pgx_lab_orders o
     WHERE o.tenant_id = p_tenant
       AND o.status IN ('submitted', 'specimen-received', 'in-progress')
       AND o.resulted_at IS NULL
       AND o.tat_breached_at IS NULL
       AND COALESCE(o.submitted_at, o.created_at) + (
         CASE o.tat_tier
           WHEN 'rapid-24h' THEN interval '24 hours'
           WHEN 'expedited-48h' THEN interval '48 hours'
           ELSE interval '120 hours'
         END
       ) <= p_now
     ORDER BY o.created_at
     FOR UPDATE
  ),
  stamped AS (
    UPDATE public.pgx_lab_orders o
       SET tat_breached_at = p_now,
           updated_at = p_now
      FROM overdue
     WHERE o.id = overdue.id
       AND o.tenant_id = p_tenant
    RETURNING o.id
  )
  SELECT COALESCE(array_agg(s.id ORDER BY s.id), ARRAY[]::uuid[]) INTO v_ids FROM stamped s;

  RETURN QUERY SELECT COALESCE(cardinality(v_ids), 0)::integer, COALESCE(v_ids, ARRAY[]::uuid[]);
END
$$;

CREATE FUNCTION job_lab_orders_tat_sweep(p_job uuid, p_worker text)
RETURNS TABLE (breached_count integer, breached_order_ids uuid[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS
$$
DECLARE
  h record;
BEGIN
  SELECT * INTO h FROM public.job_held(p_job, p_worker, ARRAY['lab-orders.tat-sweep']);
  RETURN QUERY SELECT * FROM public.lab_orders_tat_sweep(h.tenant_id, now());
END
$$;

INSERT INTO job_schedules (type, interval_seconds, max_attempts)
VALUES ('lab-orders.tat-sweep', 300, 5)
ON CONFLICT (type) DO NOTHING;

REVOKE ALL ON FUNCTION lab_orders_tat_sweep(text, timestamptz), job_lab_orders_tat_sweep(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_lab_orders_tat_sweep(uuid, text) TO telesphoros_worker;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM telesphoros_jobs;
