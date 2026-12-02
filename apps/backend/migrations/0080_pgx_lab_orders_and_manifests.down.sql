-- Spec 057 down: drops the PGx lab order, ingestion receipt, and assay manifest tables added in 0080.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

DROP TABLE pgx_ingestion_receipts;
DROP TABLE pgx_lab_orders;
DROP TABLE assay_manifests;
