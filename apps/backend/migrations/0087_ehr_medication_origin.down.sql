-- Never discard committed source evidence. The owner must see all tenants for this guard.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE patient_medications NO FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM patient_medications WHERE ehr_link_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Cannot remove EHR provenance after an import. Repair forward.';
  END IF;
END $$;
ALTER TABLE patient_medications FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_medications DROP CONSTRAINT patient_medications_ehr_shape, DROP CONSTRAINT patient_medications_ehr_link_fk,
  DROP COLUMN ehr_link_id, DROP COLUMN ehr_order_digest, DROP COLUMN ehr_batch_id, DROP COLUMN ehr_exported_at, DROP COLUMN ehr_identity_version;
