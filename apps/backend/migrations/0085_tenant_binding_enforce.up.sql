-- compat: breaking
-- DATA-01 slice 5 (specs/001-tenant-capability, T031): the database requires a tenant capability. The binding mode moves from 'dual' to 'capability'.
--
-- Until now app_tenant() and app_actor() fell back to the settings app.current_tenant_id and app.current_actor when a transaction presented no capability, and
-- anything that could run SQL as the application login could set those to any organization. From here they answer only for a capability the session issuer
-- minted: without one, every tenant policy shows no rows and every tenant-bound function refuses. The fallback's code stays until slice 6 removes it.
--
-- BEFORE APPLYING THIS: the session issuer must be running and the API must have its address (ISSUER_URL; Terraform enable_issuer). Without them the API answers
-- every signed-in request 503 "unavailable". That is the intended failure (decision D4): closed, never an empty organization.
--
-- Labelled breaking: an API image that asks no issuer for a capability stops working. One row changes; no tenant data is touched.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

-- Preconditions: the mode is 'dual', and no policy still reads the setting itself (one that did would keep trusting it whatever the mode says).
SET LOCAL ROLE telesphoros_capability; -- the owner reads and changes tenant_binding_mode (0028: the migrator cannot)
DO $pre$
DECLARE
  v_mode text;
  v_policies integer;
BEGIN
  SELECT b.mode INTO v_mode FROM public.tenant_binding_mode b;
  IF v_mode IS DISTINCT FROM 'dual' THEN
    RAISE EXCEPTION 'Migration 0085 starts from mode dual; this database is in %. Nothing was changed.', v_mode USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT count(*) INTO v_policies FROM pg_policies
   WHERE schemaname = 'public' AND (qual LIKE '%app.current_%' OR with_check LIKE '%app.current_%');
  IF v_policies <> 0 THEN
    RAISE EXCEPTION 'Migration 0085 refuses to enforce while % policies still read a session setting. Nothing was changed.', v_policies USING ERRCODE = 'invalid_parameter_value';
  END IF;
END
$pre$;

UPDATE public.tenant_binding_mode SET mode = 'capability';
RESET ROLE;
