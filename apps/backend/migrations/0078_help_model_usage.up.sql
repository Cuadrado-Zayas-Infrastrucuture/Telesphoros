-- compat: breaking
-- Labelled breaking only because the migration lint refuses REVOKE in an expand migration (the rules are textual); every object here is new and nothing older code
-- uses is changed, as in 0029 and 0048.
-- Spec 053 slice C3b (specs/003-llm-harness/help-lane.md FR-H10, decision C3-D1): the help lane's own caps, so Help can never spend the clinical lane's budget.
--   * One row per organization per day and one row for the whole fleet per month, each counting the model calls admitted. Usage counters, not clinical data and not
--     a ledger record: no question, answer, person or patient is stored here, only an organization id, a date and a count.
--   * Owned by the NOLOGIN role telesphoros_jobs, as the synthetic agentic buckets are (0029). No login holds a table privilege: the application reaches the table only
--     through help_model_admit(), which takes the organization from the transaction's binding (app_tenant()), never from its arguments.
--   * help_model_admit(tenant cap, fleet cap) admits one call when both counters are below their caps and adds one to each, atomically (fleet row, then the
--     organization's row, locked in that order). A counter only ever grows. A cap of 0 admits nothing: the caps' settings default to 0 until spec 053 C4 sets them.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
GRANT CREATE ON SCHEMA public TO telesphoros_jobs; -- only while this migration runs (revoked at its end)
SET LOCAL ROLE telesphoros_jobs;

CREATE TABLE public.help_model_usage (
  scope text NOT NULL CHECK (scope IN ('tenant', 'fleet')),
  scope_key text NOT NULL CHECK (length(scope_key) BETWEEN 1 AND 128),
  period_start date NOT NULL,
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  PRIMARY KEY (scope, scope_key, period_start),
  -- The fleet's row has one key; an organization's row is keyed by its id.
  CHECK (scope = 'tenant' OR scope_key = 'fleet')
);
-- No GRANT and no REVOKE on the table: a new table gives PUBLIC nothing, and an explicit REVOKE would write the owner's own rights into its access list,
-- which a restore does not reproduce (the backup's ownership-and-privileges check would then differ), as for the other tables this role owns (0029, 0048).

CREATE FUNCTION public.help_model_admit(p_tenant_cap integer, p_fleet_cap integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
SET lock_timeout = '2s' SET statement_timeout = '5s' AS $$
DECLARE
  v_tenant text := public.app_tenant();
  v_now timestamptz := clock_timestamp();
  v_day date;
  v_month date;
  v_fleet_used integer;
  v_tenant_used integer;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'A help model call must be bound to an active organization.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_tenant_cap IS NULL OR p_fleet_cap IS NULL OR p_tenant_cap < 0 OR p_fleet_cap < 0 THEN
    RAISE EXCEPTION 'The help model caps must be zero or more.' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_tenant_cap = 0 OR p_fleet_cap = 0 THEN
    RETURN false;
  END IF;
  v_day := (v_now AT TIME ZONE 'UTC')::date;
  v_month := date_trunc('month', v_now AT TIME ZONE 'UTC')::date;
  INSERT INTO public.help_model_usage(scope, scope_key, period_start) VALUES ('fleet', 'fleet', v_month), ('tenant', v_tenant, v_day)
    ON CONFLICT DO NOTHING;
  SELECT used INTO v_fleet_used FROM public.help_model_usage WHERE scope = 'fleet' AND scope_key = 'fleet' AND period_start = v_month FOR UPDATE;
  SELECT used INTO v_tenant_used FROM public.help_model_usage WHERE scope = 'tenant' AND scope_key = v_tenant AND period_start = v_day FOR UPDATE;
  IF v_fleet_used >= p_fleet_cap OR v_tenant_used >= p_tenant_cap THEN
    RETURN false;
  END IF;
  UPDATE public.help_model_usage SET used = used + 1
    WHERE (scope, scope_key, period_start) IN (('fleet', 'fleet', v_month), ('tenant', v_tenant, v_day));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.help_model_admit(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.help_model_admit(integer, integer) TO telesphoros_app;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM telesphoros_jobs;
