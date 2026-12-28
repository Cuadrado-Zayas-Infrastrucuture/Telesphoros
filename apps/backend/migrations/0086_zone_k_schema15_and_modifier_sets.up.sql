-- compat: breaking
-- Zone K hardening: support Knowledge Schema 1.5 (including row-level applicability predicates on
-- knowledge_recommendation_cells), add projected_at ordering index on knowledge_sets, and add a
-- parent knowledge_modifier_sets table so active gene-modifier sets are selected by projected_at
-- rather than lexicographical SHA-256 order.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE knowledge_sets DROP CONSTRAINT knowledge_sets_schema_version;
ALTER TABLE knowledge_sets
  ADD CONSTRAINT knowledge_sets_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4', '1.5'));
CREATE INDEX knowledge_sets_projected_idx ON knowledge_sets (projected_at DESC, id DESC);

ALTER TABLE knowledge_genes DROP CONSTRAINT knowledge_genes_schema_version;
ALTER TABLE knowledge_genes
  ADD CONSTRAINT knowledge_genes_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4', '1.5'));

ALTER TABLE knowledge_guidelines DROP CONSTRAINT knowledge_guidelines_schema_version;
ALTER TABLE knowledge_guidelines
  ADD CONSTRAINT knowledge_guidelines_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4', '1.5'));

ALTER TABLE knowledge_recommendation_cells
  ADD COLUMN when_predicates jsonb,
  ADD CONSTRAINT knowledge_recommendation_cells_predicates_obj CHECK (when_predicates IS NULL OR jsonb_typeof(when_predicates) = 'object');

CREATE TABLE knowledge_modifier_sets (
  id           text PRIMARY KEY,
  projected_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_modifier_sets_id_format CHECK (id ~ '^[0-9a-f]{64}$')
);
CREATE INDEX knowledge_modifier_sets_projected_idx ON knowledge_modifier_sets (projected_at DESC, id DESC);

INSERT INTO knowledge_modifier_sets (id)
SELECT DISTINCT modifier_set_id FROM knowledge_gene_modifiers
ON CONFLICT (id) DO NOTHING;

ALTER TABLE knowledge_gene_modifiers
  ADD CONSTRAINT knowledge_gene_modifiers_set_fk FOREIGN KEY (modifier_set_id)
    REFERENCES knowledge_modifier_sets (id) ON DELETE RESTRICT;

REVOKE ALL ON knowledge_modifier_sets FROM PUBLIC;
GRANT SELECT ON knowledge_modifier_sets TO telesphoros_app, telesphoros_worker;
