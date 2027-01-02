-- compat: breaking
-- Treatment episodes and structured longitudinal outcome observations (V28.3, ADR 0003).
-- Append-only ledgered tables (`treatment-episode`, `treatment-observation`), FORCE RLS,
-- composite tenant FKs, and first-class typed SQL columns for dose, UCUM units, route,
-- frequency, coded indication, starter instruments, numeric scores, and CTCAE severity.
-- Coordinate API and verifier rollout before enabling TREATMENT_EPISODE_WRITES.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE treatment_episodes (
  seq bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL CONSTRAINT treatment_episodes_tenant_id_len CHECK (length(tenant_id) BETWEEN 1 AND 128),
  created_by text NOT NULL CONSTRAINT treatment_episodes_created_by_len CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  ledger_event_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  episode_id uuid NOT NULL,
  version integer NOT NULL CONSTRAINT treatment_episodes_version CHECK (version BETWEEN 1 AND 1000000),
  medication_id uuid NOT NULL REFERENCES patient_medications(id) ON DELETE RESTRICT,
  evaluation_id uuid,
  decision_id uuid,
  status text NOT NULL CONSTRAINT treatment_episodes_status CHECK (status IN ('active','paused','completed','discontinued')),
  started_on date NOT NULL,
  ended_on date,
  discontinuation_reason text CONSTRAINT treatment_episodes_discontinuation_reason CHECK (
    discontinuation_reason IS NULL OR discontinuation_reason IN ('adverse-event','lack-of-efficacy','completed-course','pgx-guided-switch','patient-preference','other')
  ),
  dose_value numeric(12,4),
  dose_unit_ucum text,
  route text NOT NULL CONSTRAINT treatment_episodes_route CHECK (
    route IN ('oral','sublingual','intravenous','intramuscular','subcutaneous','transdermal','topical','inhaled','rectal','other')
  ),
  frequency text NOT NULL CONSTRAINT treatment_episodes_frequency CHECK (length(btrim(frequency)) BETWEEN 1 AND 64),
  indication_system text,
  indication_code text,
  indication_display text,
  pgx_guided boolean NOT NULL,
  source text NOT NULL CONSTRAINT treatment_episodes_source CHECK (source IN ('clinician-entered','patient-reported')),
  note_id uuid,
  creation_request_id uuid NOT NULL,
  creation_request_hash text NOT NULL CONSTRAINT treatment_episodes_request_hash CHECK (creation_request_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT treatment_episodes_created_by_human CHECK (created_by !~ '^system:'),
  CONSTRAINT treatment_episodes_dates CHECK (ended_on IS NULL OR ended_on >= started_on),
  CONSTRAINT treatment_episodes_status_end CHECK (
    (status = 'active' AND ended_on IS NULL AND discontinuation_reason IS NULL) OR
    (status = 'paused' AND discontinuation_reason IS NULL) OR
    (status = 'completed' AND ended_on IS NOT NULL AND (discontinuation_reason IS NULL OR discontinuation_reason = 'completed-course')) OR
    (status = 'discontinued' AND ended_on IS NOT NULL AND discontinuation_reason IS NOT NULL)
  ),
  CONSTRAINT treatment_episodes_dose_shape CHECK (
    (dose_value IS NULL AND dose_unit_ucum IS NULL) OR
    (dose_value IS NOT NULL AND dose_value > 0 AND dose_value <= 1000000 AND
     dose_unit_ucum IS NOT NULL AND length(dose_unit_ucum) BETWEEN 1 AND 32 AND dose_unit_ucum ~ '^[A-Za-z0-9./%{}[\]*^_+-]+$')
  ),
  CONSTRAINT treatment_episodes_indication_shape CHECK (
    (indication_system IS NULL AND indication_code IS NULL AND indication_display IS NULL) OR
    (indication_system IN ('ICD-10-CM','SNOMED-CT','LOCAL') AND
     indication_code IS NOT NULL AND length(btrim(indication_code)) BETWEEN 1 AND 64 AND
     indication_display IS NOT NULL AND length(btrim(indication_display)) BETWEEN 1 AND 200)
  ),
  CONSTRAINT treatment_episodes_id_tenant_patient_uq UNIQUE (id, tenant_id, patient_id),
  CONSTRAINT treatment_episodes_version_uq UNIQUE (tenant_id, episode_id, version),
  CONSTRAINT treatment_episodes_request_uq UNIQUE (tenant_id, created_by, creation_request_id),
  CONSTRAINT treatment_episodes_patient_fk FOREIGN KEY (patient_id, tenant_id) REFERENCES patients(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_episodes_evaluation_fk FOREIGN KEY (evaluation_id, tenant_id, patient_id) REFERENCES evaluations(id, tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_episodes_decision_fk FOREIGN KEY (decision_id, tenant_id) REFERENCES clinician_result_decisions(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_episodes_note_fk FOREIGN KEY (note_id, tenant_id) REFERENCES event_notes(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_episodes_event_fk FOREIGN KEY (ledger_event_id, tenant_id) REFERENCES ledger_events(id, tenant_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX treatment_episodes_patient_idx ON treatment_episodes (tenant_id, patient_id, episode_id, version DESC);
CREATE INDEX treatment_episodes_tenant_episode_idx ON treatment_episodes (tenant_id, episode_id, version DESC);
CREATE INDEX treatment_episodes_event_idx ON treatment_episodes (ledger_event_id, tenant_id);

CREATE TABLE treatment_observations (
  seq bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL CONSTRAINT treatment_observations_tenant_id_len CHECK (length(tenant_id) BETWEEN 1 AND 128),
  created_by text NOT NULL CONSTRAINT treatment_observations_created_by_len CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  ledger_event_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  episode_id uuid NOT NULL,
  episode_version_id uuid NOT NULL,
  observation_kind text NOT NULL CONSTRAINT treatment_observations_kind CHECK (observation_kind IN ('baseline','follow-up','adverse-event','discontinuation')),
  observed_on date NOT NULL,
  observed_timezone text NOT NULL CONSTRAINT treatment_observations_timezone_len CHECK (length(observed_timezone) BETWEEN 1 AND 100),
  outcome_category text NOT NULL CONSTRAINT treatment_observations_outcome CHECK (
    outcome_category IN ('improved','unchanged','worsened','adverse-event-stop','lack-of-efficacy-stop','completed','not-assessed')
  ),
  instrument_code text,
  instrument_version text,
  coding_system text,
  coding_code text,
  score_value numeric(12,4),
  score_unit_ucum text,
  severity_grade smallint,
  adherence text NOT NULL CONSTRAINT treatment_observations_adherence CHECK (
    adherence IN ('taking-reported','partially-taking-reported','not-taking-reported','not-assessed')
  ),
  source text NOT NULL CONSTRAINT treatment_observations_source CHECK (source IN ('clinician-assessed','patient-reported')),
  note_id uuid,
  creation_request_id uuid NOT NULL,
  creation_request_hash text NOT NULL CONSTRAINT treatment_observations_request_hash CHECK (creation_request_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT treatment_observations_created_by_human CHECK (created_by !~ '^system:'),
  CONSTRAINT treatment_observations_instrument_shape CHECK (
    (instrument_code IS NULL AND instrument_version IS NULL) OR
    (instrument_code IN ('PHQ-9','GAD-7','NRS-pain','INR','BP-systolic','BP-diastolic','CTCAE-v5','custom-coded') AND
     (instrument_version IS NULL OR length(btrim(instrument_version)) BETWEEN 1 AND 32))
  ),
  CONSTRAINT treatment_observations_coding_shape CHECK (
    (coding_system IS NULL AND coding_code IS NULL) OR
    (coding_system IN ('LOINC','SNOMED-CT','CTCAE','RXNORM','LOCAL') AND
     coding_code IS NOT NULL AND length(btrim(coding_code)) BETWEEN 1 AND 64)
  ),
  CONSTRAINT treatment_observations_custom_coded CHECK (
    instrument_code IS DISTINCT FROM 'custom-coded' OR (coding_system IS NOT NULL AND coding_code IS NOT NULL)
  ),
  CONSTRAINT treatment_observations_score_shape CHECK (
    (score_value IS NULL AND score_unit_ucum IS NULL) OR
    (score_value IS NOT NULL AND score_value BETWEEN -1000000 AND 1000000 AND
     score_unit_ucum IS NOT NULL AND length(score_unit_ucum) BETWEEN 1 AND 32 AND score_unit_ucum ~ '^[A-Za-z0-9./%{}[\]*^_+-]+$')
  ),
  CONSTRAINT treatment_observations_severity_shape CHECK (
    severity_grade IS NULL OR (severity_grade BETWEEN 1 AND 5 AND (observation_kind IN ('adverse-event','discontinuation') OR instrument_code = 'CTCAE-v5'))
  ),
  CONSTRAINT treatment_observations_request_uq UNIQUE (tenant_id, created_by, creation_request_id),
  CONSTRAINT treatment_observations_patient_fk FOREIGN KEY (patient_id, tenant_id) REFERENCES patients(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_observations_episode_fk FOREIGN KEY (episode_version_id, tenant_id, patient_id) REFERENCES treatment_episodes(id, tenant_id, patient_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_observations_note_fk FOREIGN KEY (note_id, tenant_id) REFERENCES event_notes(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT treatment_observations_event_fk FOREIGN KEY (ledger_event_id, tenant_id) REFERENCES ledger_events(id, tenant_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX treatment_observations_episode_idx ON treatment_observations (tenant_id, episode_id, observed_on DESC, seq DESC);
CREATE INDEX treatment_observations_patient_idx ON treatment_observations (tenant_id, patient_id, observed_on DESC, seq DESC);
CREATE INDEX treatment_observations_event_idx ON treatment_observations (ledger_event_id, tenant_id);

CREATE FUNCTION treatment_episodes_check() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE prior public.treatment_episodes%ROWTYPE; member text; member_version bigint;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM public.app_tenant() OR NEW.created_by IS DISTINCT FROM public.app_actor() THEN
    RAISE EXCEPTION 'Treatment episodes must use the bound clinician and organization.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT sub, version INTO member, member_version FROM public.tenant_memberships
    WHERE tenant_id = NEW.tenant_id AND sub = NEW.created_by AND status = 'active' AND 'clinician' = ANY(roles);
  IF member IS NULL OR NOT public.membership_assert_current(member, member_version) THEN
    RAISE EXCEPTION 'A current clinician is required.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('treatment-episodes:' || NEW.tenant_id || ':' || NEW.episode_id::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.patients p WHERE p.id = NEW.patient_id AND p.tenant_id = NEW.tenant_id AND p.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Patient is unavailable.' USING ERRCODE = 'TE002';
  END IF;
  IF public.patient_merged_into(NEW.tenant_id, NEW.patient_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot write treatment episodes onto a merged patient chart.' USING ERRCODE = 'TE003';
  END IF;
  SELECT * INTO prior FROM public.treatment_episodes
    WHERE tenant_id = NEW.tenant_id AND episode_id = NEW.episode_id ORDER BY version DESC LIMIT 1;
  IF NEW.version IS DISTINCT FROM COALESCE(prior.version, 0) + 1 THEN
    RAISE EXCEPTION 'Treatment episode changed.' USING ERRCODE = 'TE001';
  END IF;
  IF prior.id IS NOT NULL AND (NEW.patient_id <> prior.patient_id OR NEW.medication_id <> prior.medication_id) THEN
    RAISE EXCEPTION 'Treatment episode patient and medication cannot change.' USING ERRCODE = 'TE002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.patient_medications m WHERE m.id = NEW.medication_id AND m.tenant_id = NEW.tenant_id AND m.patient_id = NEW.patient_id) THEN
    RAISE EXCEPTION 'Medication is unavailable for this patient.' USING ERRCODE = 'TE002';
  END IF;
  IF NEW.decision_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.clinician_result_decisions d WHERE d.id = NEW.decision_id AND d.tenant_id = NEW.tenant_id AND d.patient_id = NEW.patient_id
  ) THEN
    RAISE EXCEPTION 'Clinician decision is unavailable for this patient.' USING ERRCODE = 'TE002';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION treatment_episodes_check() FROM PUBLIC;

CREATE FUNCTION treatment_observations_check() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE ep public.treatment_episodes%ROWTYPE; member text; member_version bigint;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM public.app_tenant() OR NEW.created_by IS DISTINCT FROM public.app_actor() THEN
    RAISE EXCEPTION 'Treatment observations must use the bound clinician and organization.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT sub, version INTO member, member_version FROM public.tenant_memberships
    WHERE tenant_id = NEW.tenant_id AND sub = NEW.created_by AND status = 'active' AND 'clinician' = ANY(roles);
  IF member IS NULL OR NOT public.membership_assert_current(member, member_version) THEN
    RAISE EXCEPTION 'A current clinician is required.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.patients p WHERE p.id = NEW.patient_id AND p.tenant_id = NEW.tenant_id AND p.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Patient is unavailable.' USING ERRCODE = 'TE002';
  END IF;
  IF public.patient_merged_into(NEW.tenant_id, NEW.patient_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot write treatment observations onto a merged patient chart.' USING ERRCODE = 'TE003';
  END IF;
  SELECT * INTO ep FROM public.treatment_episodes
    WHERE id = NEW.episode_version_id AND tenant_id = NEW.tenant_id AND patient_id = NEW.patient_id;
  IF ep.id IS NULL OR ep.episode_id IS DISTINCT FROM NEW.episode_id THEN
    RAISE EXCEPTION 'Treatment episode context is unavailable.' USING ERRCODE = 'TE002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.observed_timezone) THEN
    RAISE EXCEPTION 'Unknown observation timezone.' USING ERRCODE = 'TE002';
  END IF;
  IF public.patient_followups_due_state(NEW.observed_on, NEW.observed_timezone, clock_timestamp()) = 'upcoming' THEN
    RAISE EXCEPTION 'Observation date cannot be in the future.' USING ERRCODE = 'TE002';
  END IF;
  IF NEW.observation_kind <> 'baseline' AND NEW.observed_on < ep.started_on THEN
    RAISE EXCEPTION 'Post-baseline observation cannot precede episode start date.' USING ERRCODE = 'TE002';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION treatment_observations_check() FROM PUBLIC;

CREATE TRIGGER treatment_episodes_check BEFORE INSERT ON treatment_episodes FOR EACH ROW EXECUTE FUNCTION treatment_episodes_check();
CREATE CONSTRAINT TRIGGER treatment_episodes_has_event AFTER INSERT ON treatment_episodes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_row_has_event();
CREATE TRIGGER treatment_episodes_append_only BEFORE UPDATE OR DELETE ON treatment_episodes FOR EACH ROW EXECUTE FUNCTION refuse_mutation();
CREATE TRIGGER treatment_episodes_no_truncate BEFORE TRUNCATE ON treatment_episodes FOR EACH STATEMENT EXECUTE FUNCTION refuse_mutation();
ALTER TABLE treatment_episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE treatment_episodes FORCE ROW LEVEL SECURITY;
CREATE POLICY treatment_episodes_tenant ON treatment_episodes FOR ALL TO telesphoros_app USING (tenant_id = (SELECT public.app_tenant())) WITH CHECK (tenant_id = (SELECT public.app_tenant()));
CREATE POLICY treatment_episodes_ledger ON treatment_episodes FOR SELECT TO telesphoros_ledger USING (tenant_id = (SELECT public.app_tenant()));
CREATE POLICY treatment_episodes_verifier ON treatment_episodes FOR SELECT TO telesphoros_ledger_verifier USING (true);
REVOKE ALL ON treatment_episodes FROM PUBLIC;
GRANT SELECT, INSERT ON treatment_episodes TO telesphoros_app;
GRANT SELECT ON treatment_episodes TO telesphoros_ledger, telesphoros_ledger_verifier;

CREATE TRIGGER treatment_observations_check BEFORE INSERT ON treatment_observations FOR EACH ROW EXECUTE FUNCTION treatment_observations_check();
CREATE CONSTRAINT TRIGGER treatment_observations_has_event AFTER INSERT ON treatment_observations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_row_has_event();
CREATE TRIGGER treatment_observations_append_only BEFORE UPDATE OR DELETE ON treatment_observations FOR EACH ROW EXECUTE FUNCTION refuse_mutation();
CREATE TRIGGER treatment_observations_no_truncate BEFORE TRUNCATE ON treatment_observations FOR EACH STATEMENT EXECUTE FUNCTION refuse_mutation();
ALTER TABLE treatment_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE treatment_observations FORCE ROW LEVEL SECURITY;
CREATE POLICY treatment_observations_tenant ON treatment_observations FOR ALL TO telesphoros_app USING (tenant_id = (SELECT public.app_tenant())) WITH CHECK (tenant_id = (SELECT public.app_tenant()));
CREATE POLICY treatment_observations_ledger ON treatment_observations FOR SELECT TO telesphoros_ledger USING (tenant_id = (SELECT public.app_tenant()));
CREATE POLICY treatment_observations_verifier ON treatment_observations FOR SELECT TO telesphoros_ledger_verifier USING (true);
REVOKE ALL ON treatment_observations FROM PUBLIC;
GRANT SELECT, INSERT ON treatment_observations TO telesphoros_app;
GRANT SELECT ON treatment_observations TO telesphoros_ledger, telesphoros_ledger_verifier;

-- Register both new clinical record tables with the hash-chained ledger (0076's set plus two).
GRANT CREATE ON SCHEMA public TO telesphoros_ledger; -- only while this migration runs (revoked at its end)
SET LOCAL ROLE telesphoros_ledger;

ALTER TABLE ledger_events DROP CONSTRAINT ledger_events_type_valid;
ALTER TABLE ledger_events DROP CONSTRAINT ledger_events_type_subject;
ALTER TABLE ledger_events ADD CONSTRAINT ledger_events_type_valid CHECK (event_type IN
  ('capture', 'capture-decision', 'evaluation', 'correction', 'dispute', 'dispute-decision', 'patient-link-decision',
   'patient-merge-proposal', 'patient-merge-decision', 'clinician-result-decision', 'result-acknowledgement', 'data-provenance', 'use-grant', 'use-grant-validation', 'use-withdrawal', 'use-restriction', 'tenant-use-terms', 'patient-demographics', 'patient-medication', 'patient-followup', 'structured-report-revision', 'structured-finding-review', 'structured-source-resolution', 'patient-followup-closure-ack', 'treatment-episode', 'treatment-observation', 'redaction', 'checkpoint'));
ALTER TABLE ledger_events ADD CONSTRAINT ledger_events_type_subject CHECK (subject_table = CASE event_type
  WHEN 'capture'                      THEN 'report_captures'
  WHEN 'capture-decision'             THEN 'capture_acceptances'
  WHEN 'evaluation'                   THEN 'evaluations'
  WHEN 'correction'                   THEN 'corrections'
  WHEN 'dispute'                      THEN 'cell_disputes'
  WHEN 'dispute-decision'             THEN 'cell_dispute_decisions'
  WHEN 'patient-link-decision'        THEN 'report_patient_decisions'
  WHEN 'patient-merge-proposal'       THEN 'patient_merge_proposals'
  WHEN 'patient-merge-decision'       THEN 'patient_merge_decisions'
  WHEN 'clinician-result-decision'    THEN 'clinician_result_decisions'
  WHEN 'result-acknowledgement'       THEN 'result_acknowledgements'
  WHEN 'data-provenance'              THEN 'data_provenance'
  WHEN 'use-grant'                    THEN 'use_grants'
  WHEN 'use-grant-validation'         THEN 'use_grant_validations'
  WHEN 'use-withdrawal'               THEN 'use_withdrawals'
  WHEN 'use-restriction'              THEN 'use_restrictions'
  WHEN 'tenant-use-terms'             THEN 'tenant_use_terms'
  WHEN 'patient-demographics'         THEN 'patient_demographics'
  WHEN 'patient-medication'           THEN 'patient_medications'
  WHEN 'patient-followup'             THEN 'patient_followups'
  WHEN 'structured-report-revision'   THEN 'structured_report_revisions'
  WHEN 'structured-finding-review'    THEN 'structured_finding_reviews'
  WHEN 'structured-source-resolution' THEN 'structured_source_resolutions'
  WHEN 'patient-followup-closure-ack' THEN 'patient_followup_closure_acks'
  WHEN 'treatment-episode'            THEN 'treatment_episodes'
  WHEN 'treatment-observation'        THEN 'treatment_observations'
  WHEN 'redaction'                    THEN 'event_notes'
  WHEN 'checkpoint'                   THEN 'ledger_checkpoints'
END);

CREATE OR REPLACE FUNCTION ledger_event_row_exists() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE ok boolean;
BEGIN
  CASE NEW.subject_table
    WHEN 'report_captures' THEN
      SELECT true INTO ok FROM public.report_captures r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'capture_acceptances' THEN
      SELECT true INTO ok FROM public.capture_acceptances r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'evaluations' THEN
      SELECT true INTO ok FROM public.evaluations r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'corrections' THEN
      SELECT true INTO ok FROM public.corrections r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'cell_disputes' THEN
      SELECT true INTO ok FROM public.cell_disputes r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'cell_dispute_decisions' THEN
      SELECT true INTO ok FROM public.cell_dispute_decisions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'report_patient_decisions' THEN
      SELECT true INTO ok FROM public.report_patient_decisions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'patient_merge_proposals' THEN
      SELECT true INTO ok FROM public.patient_merge_proposals r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'patient_merge_decisions' THEN
      SELECT true INTO ok FROM public.patient_merge_decisions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'clinician_result_decisions' THEN
      SELECT true INTO ok FROM public.clinician_result_decisions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'result_acknowledgements' THEN
      SELECT true INTO ok FROM public.result_acknowledgements r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'data_provenance' THEN
      SELECT true INTO ok FROM public.data_provenance r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'use_grants' THEN
      SELECT true INTO ok FROM public.use_grants r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'use_grant_validations' THEN
      SELECT true INTO ok FROM public.use_grant_validations r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'use_withdrawals' THEN
      SELECT true INTO ok FROM public.use_withdrawals r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'use_restrictions' THEN
      SELECT true INTO ok FROM public.use_restrictions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'tenant_use_terms' THEN
      SELECT true INTO ok FROM public.tenant_use_terms r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'patient_demographics' THEN
      SELECT true INTO ok FROM public.patient_demographics r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'patient_medications' THEN
      SELECT true INTO ok FROM public.patient_medications r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'patient_followups' THEN
      SELECT true INTO ok FROM public.patient_followups r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'structured_report_revisions' THEN
      SELECT true INTO ok FROM public.structured_report_revisions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'structured_finding_reviews' THEN
      SELECT true INTO ok FROM public.structured_finding_reviews r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'structured_source_resolutions' THEN
      SELECT true INTO ok FROM public.structured_source_resolutions r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'patient_followup_closure_acks' THEN
      SELECT true INTO ok FROM public.patient_followup_closure_acks r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'treatment_episodes' THEN
      SELECT true INTO ok FROM public.treatment_episodes r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'treatment_observations' THEN
      SELECT true INTO ok FROM public.treatment_observations r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'ledger_checkpoints' THEN
      SELECT true INTO ok FROM public.ledger_checkpoints r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.ledger_event_id = NEW.id AND r.created_by = NEW.actor_sub;
    WHEN 'event_notes' THEN
      -- A redaction event: the note exists in this tenant and is redacted by this very transaction.
      SELECT true INTO ok FROM public.event_notes r WHERE r.id = NEW.subject_id AND r.tenant_id = NEW.tenant_id AND r.redacted_at IS NOT NULL;
    ELSE
      ok := false;
  END CASE;
  IF ok IS NOT TRUE THEN
    RAISE EXCEPTION 'A ledger event must describe an existing row of the same tenant, authored by the event actor.' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END $$;

RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM telesphoros_ledger;
