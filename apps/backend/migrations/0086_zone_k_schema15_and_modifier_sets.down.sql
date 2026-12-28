-- Restores the 0079 Zone K schema. Refuses while any projected row uses schema 1.5 or carries
-- a non-null when_predicates value (repair forward rather than silently dropping clinical metadata).
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM knowledge_sets WHERE schema_version = '1.5')
     OR EXISTS (SELECT 1 FROM knowledge_genes WHERE schema_version = '1.5')
     OR EXISTS (SELECT 1 FROM knowledge_guidelines WHERE schema_version = '1.5')
     OR EXISTS (SELECT 1 FROM knowledge_recommendation_cells WHERE when_predicates IS NOT NULL) THEN
    RAISE EXCEPTION 'Refusing to revert: projected Zone K rows use schema 1.5 or when_predicates. Repair forward.';
  END IF;
END $$;

ALTER TABLE knowledge_gene_modifiers DROP CONSTRAINT knowledge_gene_modifiers_set_fk;
DROP TABLE IF EXISTS knowledge_modifier_sets;

DROP INDEX IF EXISTS knowledge_sets_projected_idx;

ALTER TABLE knowledge_recommendation_cells
  DROP CONSTRAINT knowledge_recommendation_cells_predicates_obj,
  DROP COLUMN when_predicates;

ALTER TABLE knowledge_guidelines DROP CONSTRAINT knowledge_guidelines_schema_version;
ALTER TABLE knowledge_guidelines
  ADD CONSTRAINT knowledge_guidelines_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4'));

ALTER TABLE knowledge_genes DROP CONSTRAINT knowledge_genes_schema_version;
ALTER TABLE knowledge_genes
  ADD CONSTRAINT knowledge_genes_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4'));

ALTER TABLE knowledge_sets DROP CONSTRAINT knowledge_sets_schema_version;
ALTER TABLE knowledge_sets
  ADD CONSTRAINT knowledge_sets_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4'));
