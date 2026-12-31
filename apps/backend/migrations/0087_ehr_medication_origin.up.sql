-- compat: breaking
-- The verifier must understand the optional provenance before any EHR medication is written.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE patient_medications
  ADD COLUMN ehr_link_id uuid,
  ADD COLUMN ehr_order_digest bytea,
  ADD COLUMN ehr_batch_id uuid,
  ADD COLUMN ehr_exported_at timestamptz,
  ADD COLUMN ehr_identity_version integer,
  ADD CONSTRAINT patient_medications_ehr_link_fk FOREIGN KEY (ehr_link_id,tenant_id,patient_id)
    REFERENCES patient_identifiers(id,tenant_id,patient_id) ON DELETE RESTRICT,
  ADD CONSTRAINT patient_medications_ehr_shape CHECK (
    (ehr_link_id IS NULL AND ehr_order_digest IS NULL AND ehr_batch_id IS NULL AND ehr_exported_at IS NULL AND ehr_identity_version IS NULL)
    OR (ehr_link_id IS NOT NULL AND ehr_order_digest IS NOT NULL AND octet_length(ehr_order_digest)=32
      AND ehr_batch_id IS NOT NULL AND ehr_exported_at IS NOT NULL AND isfinite(ehr_exported_at)
      AND ehr_identity_version IS NOT NULL AND ehr_identity_version > 0
      AND source='clinician-entered' AND version=1 AND status='active')
  );
-- The keyed order digest covers the endpoint and logical order ID, independent of actor and chart.
CREATE UNIQUE INDEX patient_medications_ehr_order_uq ON patient_medications (tenant_id,ehr_order_digest) WHERE ehr_order_digest IS NOT NULL;
CREATE INDEX patient_medications_ehr_batch_idx ON patient_medications (tenant_id,created_by,ehr_batch_id) WHERE ehr_batch_id IS NOT NULL;
