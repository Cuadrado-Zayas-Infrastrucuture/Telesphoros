-- compat: breaking
-- Reverts 0085: the binding mode goes back to 'dual', so a transaction without a capability is bound by the session settings again. That REOPENS the gap DATA-01
-- closes (anything running SQL as the application login can name any organization). It is for synthetic data only; with real data, restore the issuer instead.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';

SET LOCAL ROLE telesphoros_capability;
DO $pre$
DECLARE v_mode text;
BEGIN
  SELECT b.mode INTO v_mode FROM public.tenant_binding_mode b;
  IF v_mode IS DISTINCT FROM 'capability' THEN
    RAISE EXCEPTION 'Reverting 0085 expects mode capability; this database is in %. Nothing was changed.', v_mode USING ERRCODE = 'invalid_parameter_value';
  END IF;
END
$pre$;
UPDATE public.tenant_binding_mode SET mode = 'dual';
RESET ROLE;
