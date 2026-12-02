-- compat: breaking
-- Labelled breaking only because the textual migration lint refuses the token TRUNCATE in an expand migration
-- (used here strictly in BEFORE TRUNCATE append-only triggers); every object here is new and older code is unaffected.
-- Spec 057: PGx assay manifest catalog, tenant-scoped outbound PGx lab orders, and append-only inbound
-- structured ingestion receipts (FHIR R4 Genomics Reporting 3.0.0 & HL7 v2 ORU^R01).
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE assay_manifests (
  id                   text PRIMARY KEY,
  laboratory_id        text NOT NULL,
  version              text NOT NULL,
  method               text NOT NULL,
  reference_assembly   text NOT NULL,
  nomenclature_version text NOT NULL,
  specimen_types       text[] NOT NULL,
  target_genes         jsonb NOT NULL,
  limitations          text[] NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assay_manifests_id_len CHECK (length(id) BETWEEN 1 AND 128),
  CONSTRAINT assay_manifests_lab_len CHECK (length(laboratory_id) BETWEEN 1 AND 128),
  CONSTRAINT assay_manifests_specimen_nonempty CHECK (cardinality(specimen_types) >= 1),
  CONSTRAINT assay_manifests_target_genes_arr CHECK (jsonb_typeof(target_genes) = 'array'),
  CONSTRAINT assay_manifests_limitations_nonempty CHECK (cardinality(limitations) >= 1)
);
CREATE INDEX assay_manifests_lab_idx ON assay_manifests (laboratory_id, version);
GRANT SELECT ON assay_manifests TO telesphoros_app, telesphoros_worker;

CREATE TABLE pgx_lab_orders (
  id                      uuid PRIMARY KEY,
  tenant_id               text NOT NULL,
  patient_id              uuid NOT NULL,
  created_by              text NOT NULL,
  order_number            text NOT NULL,
  filler_order_number     text,
  channel                 text NOT NULL,
  status                  text NOT NULL,
  panel_code              text NOT NULL,
  panel_display           text NOT NULL,
  target_genes            text[] NOT NULL,
  specimen_type           text NOT NULL,
  priority                text NOT NULL,
  tat_tier                text NOT NULL,
  consent_record_id       text NOT NULL,
  assay_manifest_id       text,
  outbound_payload_sha256 text NOT NULL,
  submitted_at            timestamptz,
  resulted_at             timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pgx_lab_orders_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT pgx_lab_orders_tenant_order_number_uq UNIQUE (tenant_id, order_number),
  CONSTRAINT pgx_lab_orders_patient_fk FOREIGN KEY (patient_id, tenant_id) REFERENCES patients (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT pgx_lab_orders_manifest_fk FOREIGN KEY (assay_manifest_id) REFERENCES assay_manifests (id) ON DELETE RESTRICT,
  CONSTRAINT pgx_lab_orders_tenant_id_len CHECK (length(tenant_id) BETWEEN 1 AND 128),
  CONSTRAINT pgx_lab_orders_created_by_len CHECK (length(created_by) BETWEEN 1 AND 128),
  CONSTRAINT pgx_lab_orders_order_number_len CHECK (length(order_number) BETWEEN 1 AND 96),
  CONSTRAINT pgx_lab_orders_channel_valid CHECK (channel IN ('fhir-r4', 'hl7-v2')),
  CONSTRAINT pgx_lab_orders_status_valid CHECK (status IN ('draft', 'submitted', 'specimen-received', 'in-progress', 'resulted', 'cancelled', 'failed')),
  CONSTRAINT pgx_lab_orders_genes_nonempty CHECK (cardinality(target_genes) BETWEEN 1 AND 30),
  CONSTRAINT pgx_lab_orders_specimen_valid CHECK (specimen_type IN ('buccal-swab', 'whole-blood', 'saliva', 'dna')),
  CONSTRAINT pgx_lab_orders_priority_valid CHECK (priority IN ('routine', 'urgent', 'stat')),
  CONSTRAINT pgx_lab_orders_tat_tier_valid CHECK (tat_tier IN ('standard-5d', 'expedited-48h', 'rapid-24h')),
  CONSTRAINT pgx_lab_orders_sha256_format CHECK (outbound_payload_sha256 ~ '^[0-9a-f]{64}$')
);
CREATE INDEX pgx_lab_orders_tenant_patient_idx ON pgx_lab_orders (tenant_id, patient_id, created_at DESC);
CREATE INDEX pgx_lab_orders_tenant_status_idx ON pgx_lab_orders (tenant_id, status, created_at DESC);

CREATE TRIGGER pgx_lab_orders_no_delete BEFORE DELETE ON pgx_lab_orders FOR EACH ROW EXECUTE FUNCTION refuse_mutation();
CREATE TRIGGER pgx_lab_orders_no_truncate BEFORE TRUNCATE ON pgx_lab_orders FOR EACH STATEMENT EXECUTE FUNCTION refuse_mutation();

ALTER TABLE pgx_lab_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE pgx_lab_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY pgx_lab_orders_tenant ON pgx_lab_orders FOR ALL TO telesphoros_app
  USING (tenant_id = (SELECT public.app_tenant()))
  WITH CHECK (tenant_id = (SELECT public.app_tenant()));
GRANT SELECT, INSERT, UPDATE ON pgx_lab_orders TO telesphoros_app;

CREATE TABLE pgx_ingestion_receipts (
  id                  uuid PRIMARY KEY,
  tenant_id           text NOT NULL,
  order_id            uuid,
  created_by          text NOT NULL,
  channel             text NOT NULL,
  status              text NOT NULL,
  raw_payload_sha256  text NOT NULL,
  raw_payload_bytes   integer NOT NULL,
  source_report_id    text,
  placer_order_number text,
  filler_order_number text,
  hold_reasons        jsonb NOT NULL,
  canonical_result    jsonb NOT NULL,
  audit_attachments   jsonb NOT NULL,
  received_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pgx_ingestion_receipts_order_fk FOREIGN KEY (order_id, tenant_id) REFERENCES pgx_lab_orders (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT pgx_ingestion_receipts_tenant_id_len CHECK (length(tenant_id) BETWEEN 1 AND 128),
  CONSTRAINT pgx_ingestion_receipts_created_by_len CHECK (length(created_by) BETWEEN 1 AND 128),
  CONSTRAINT pgx_ingestion_receipts_channel_valid CHECK (channel IN ('fhir-r4-genomics-3.0.0', 'hl7-v2-oru-r01')),
  CONSTRAINT pgx_ingestion_receipts_status_valid CHECK (status IN ('ready', 'held')),
  CONSTRAINT pgx_ingestion_receipts_sha256_format CHECK (raw_payload_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT pgx_ingestion_receipts_bytes_nonneg CHECK (raw_payload_bytes >= 0),
  CONSTRAINT pgx_ingestion_receipts_holds_arr CHECK (jsonb_typeof(hold_reasons) = 'array'),
  CONSTRAINT pgx_ingestion_receipts_result_obj CHECK (jsonb_typeof(canonical_result) = 'object'),
  CONSTRAINT pgx_ingestion_receipts_attachments_arr CHECK (jsonb_typeof(audit_attachments) = 'array')
);
CREATE INDEX pgx_ingestion_receipts_tenant_received_idx ON pgx_ingestion_receipts (tenant_id, received_at DESC);
CREATE INDEX pgx_ingestion_receipts_tenant_order_idx ON pgx_ingestion_receipts (tenant_id, order_id) WHERE order_id IS NOT NULL;

CREATE TRIGGER pgx_ingestion_receipts_append_only BEFORE UPDATE OR DELETE ON pgx_ingestion_receipts FOR EACH ROW EXECUTE FUNCTION refuse_mutation();
CREATE TRIGGER pgx_ingestion_receipts_no_truncate BEFORE TRUNCATE ON pgx_ingestion_receipts FOR EACH STATEMENT EXECUTE FUNCTION refuse_mutation();

ALTER TABLE pgx_ingestion_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pgx_ingestion_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY pgx_ingestion_receipts_tenant ON pgx_ingestion_receipts FOR ALL TO telesphoros_app
  USING (tenant_id = (SELECT public.app_tenant()))
  WITH CHECK (tenant_id = (SELECT public.app_tenant()));
GRANT SELECT, INSERT ON pgx_ingestion_receipts TO telesphoros_app;
