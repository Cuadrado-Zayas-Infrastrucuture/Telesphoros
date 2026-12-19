-- compat: breaking
-- Restores the 0067 body of patient_followups_check verbatim, then drops clinician_current_in_tenant. It changes no data. With an issuer in use, a reminder can
-- then again be assigned only to oneself.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION public.patient_followups_check() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE prior public.patient_followups%ROWTYPE; member text; member_version bigint;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM public.app_tenant() OR NEW.created_by IS DISTINCT FROM public.app_actor() THEN
    RAISE EXCEPTION 'Follow-ups must use the bound clinician and organization.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT sub, version INTO member, member_version FROM public.tenant_memberships WHERE tenant_id=NEW.tenant_id AND sub=NEW.created_by AND status='active' AND 'clinician'=ANY(roles);
  IF member IS NULL OR NOT public.membership_assert_current(member, member_version) THEN RAISE EXCEPTION 'A current clinician is required.' USING ERRCODE = 'insufficient_privilege'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('patient-followups:' || NEW.tenant_id || ':' || NEW.thread_id::text, 0));
  SELECT * INTO prior FROM public.patient_followups WHERE tenant_id=NEW.tenant_id AND thread_id=NEW.thread_id ORDER BY version DESC LIMIT 1;
  IF NEW.version IS DISTINCT FROM COALESCE(prior.version,0)+1 THEN
    RAISE EXCEPTION 'Follow-up changed.' USING ERRCODE = 'FU001';
  END IF;
  IF prior.id IS NULL AND NEW.action NOT IN ('schedule','document') THEN RAISE EXCEPTION 'Follow-up history required.' USING ERRCODE = 'FU002'; END IF;
  IF prior.id IS NOT NULL AND (NEW.patient_id <> prior.patient_id OR NEW.medication_id <> prior.medication_id OR NEW.decision_id IS DISTINCT FROM prior.decision_id OR NEW.action='schedule') THEN
    RAISE EXCEPTION 'Follow-up context cannot change.' USING ERRCODE = 'FU002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.patients WHERE id=NEW.patient_id AND tenant_id=NEW.tenant_id AND deleted_at IS NULL) OR
     NOT EXISTS (SELECT 1 FROM public.patient_medications WHERE id=NEW.medication_id AND tenant_id=NEW.tenant_id AND patient_id=NEW.patient_id) OR
     (NEW.decision_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clinician_result_decisions WHERE id=NEW.decision_id AND tenant_id=NEW.tenant_id AND patient_id=NEW.patient_id)) THEN
    RAISE EXCEPTION 'Follow-up context is unavailable.' USING ERRCODE = 'FU002';
  END IF;
  IF NEW.action IN ('reschedule','dismiss') AND prior.due_date IS NULL THEN RAISE EXCEPTION 'This reminder is closed.' USING ERRCODE = 'FU001'; END IF;
  IF NEW.action='amend' AND (prior.action NOT IN ('document','amend') OR prior.created_by <> NEW.created_by OR
     NEW.due_date IS DISTINCT FROM prior.due_date OR NEW.due_timezone IS DISTINCT FROM prior.due_timezone OR NEW.assignee IS DISTINCT FROM prior.assignee) THEN
    RAISE EXCEPTION 'Only the author can correct the latest assessment without changing its reminder.' USING ERRCODE = 'FU002';
  END IF;
  IF NEW.due_timezone IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=NEW.due_timezone) THEN
    RAISE EXCEPTION 'Unknown timezone.' USING ERRCODE = 'FU002';
  END IF;
  IF NEW.assignee IS NOT NULL AND NEW.action <> 'amend' THEN
    SELECT sub, version INTO member, member_version FROM public.tenant_memberships WHERE tenant_id=NEW.tenant_id AND sub=NEW.assignee AND status='active' AND 'clinician'=ANY(roles);
    IF member IS NULL OR NOT public.membership_assert_current(member, member_version) THEN RAISE EXCEPTION 'Choose a current clinician.' USING ERRCODE = 'FU002'; END IF;
  END IF;
  IF NEW.assessment IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=NEW.assessment->>'timezone') THEN
    RAISE EXCEPTION 'Unknown assessment timezone.' USING ERRCODE = 'FU002';
  END IF;
  IF NEW.assessment IS NOT NULL AND (public.patient_followups_due_state((NEW.assessment->>'date')::date,NEW.assessment->>'timezone',clock_timestamp())='upcoming' OR
    (NEW.due_date IS NOT NULL AND NEW.due_date < (NEW.assessment->>'date')::date)) THEN
    RAISE EXCEPTION 'Check assessment and follow-up dates.' USING ERRCODE = 'FU002';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$;
DROP FUNCTION public.clinician_current_in_tenant(text);
