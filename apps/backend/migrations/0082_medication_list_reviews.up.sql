-- compat: breaking
-- Labelled breaking only because the textual migration lint refuses the token TRUNCATE in an expand migration
-- (used here strictly in a BEFORE TRUNCATE append-only trigger); the table is new and older code is unaffected, as in 0080.
-- Workflow item #12 (operations overview), issue #246: a recorded run of the monthly medication-list review. An
-- organisational record, not a clinical one and not a ledger record: who recorded the run, when, which verified drug-list
-- version it covered, and how many ingredients that list held. No patient, medication or result is stored here.
-- Append-only, as the ingestion receipts are (0080): a run is recorded once and never edited or removed.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE medication_list_reviews (
  seq              bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  id               uuid PRIMARY KEY,
  tenant_id        text NOT NULL,
  recorded_by      text NOT NULL,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  list_version     text NOT NULL,
  ingredient_count integer NOT NULL,
  CONSTRAINT medication_list_reviews_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT medication_list_reviews_tenant_id_len CHECK (length(tenant_id) BETWEEN 1 AND 128),
  CONSTRAINT medication_list_reviews_recorded_by_len CHECK (length(recorded_by) BETWEEN 1 AND 128),
  CONSTRAINT medication_list_reviews_list_version_format CHECK (list_version ~ '^[0-9a-f]{64}$'),
  CONSTRAINT medication_list_reviews_ingredient_count_nonneg CHECK (ingredient_count >= 0)
);
CREATE INDEX medication_list_reviews_tenant_recorded_idx ON medication_list_reviews (tenant_id, recorded_at DESC);

CREATE TRIGGER medication_list_reviews_append_only BEFORE UPDATE OR DELETE ON medication_list_reviews FOR EACH ROW EXECUTE FUNCTION refuse_mutation();
CREATE TRIGGER medication_list_reviews_no_truncate BEFORE TRUNCATE ON medication_list_reviews FOR EACH STATEMENT EXECUTE FUNCTION refuse_mutation();

ALTER TABLE medication_list_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE medication_list_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY medication_list_reviews_tenant ON medication_list_reviews FOR ALL TO telesphoros_app
  USING (tenant_id = (SELECT public.app_tenant()))
  WITH CHECK (tenant_id = (SELECT public.app_tenant()));
GRANT SELECT, INSERT ON medication_list_reviews TO telesphoros_app;
