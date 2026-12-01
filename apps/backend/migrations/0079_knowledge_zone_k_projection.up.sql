-- compat: expand
-- Spec 054: global read-only PostgreSQL Zone K projection tables (knowledge_sets, knowledge_genes, knowledge_alleles,
-- knowledge_guidelines, knowledge_recommendation_cells, knowledge_gene_modifiers). Owned by the migrator; readable only
-- (`SELECT`) by telesphoros_app and telesphoros_worker; no tenant_id column.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE knowledge_sets (
  id                 text PRIMARY KEY,
  schema_version     text NOT NULL,
  mode               text NOT NULL,
  contains_synthetic boolean NOT NULL,
  all_reviewed       boolean NOT NULL,
  file_count         integer NOT NULL,
  guideline_count    integer NOT NULL,
  projected_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_sets_id_format CHECK (id ~ '^[0-9a-f]{64}$'),
  CONSTRAINT knowledge_sets_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4')),
  CONSTRAINT knowledge_sets_mode CHECK (mode IN ('production', 'non-production')),
  CONSTRAINT knowledge_sets_counts CHECK (file_count >= 0 AND guideline_count >= 0)
);

CREATE TABLE knowledge_genes (
  knowledge_set_id    text NOT NULL,
  gene                text NOT NULL,
  file_id             text NOT NULL,
  schema_version      text NOT NULL,
  hgnc_id             text,
  pharmvar_version    text,
  origin              text,
  method_type         text,
  phenotypes          jsonb NOT NULL,
  copy_number_support jsonb,
  provenance          jsonb NOT NULL,
  signed_by           text[] NOT NULL,
  PRIMARY KEY (knowledge_set_id, gene),
  CONSTRAINT knowledge_genes_set_fk FOREIGN KEY (knowledge_set_id) REFERENCES knowledge_sets (id) ON DELETE RESTRICT,
  CONSTRAINT knowledge_genes_gene_format CHECK (gene ~ '^[A-Z][A-Za-z0-9-]{0,19}$'),
  CONSTRAINT knowledge_genes_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4')),
  CONSTRAINT knowledge_genes_origin CHECK (origin IS NULL OR origin IN ('cpic', 'pharmgkb', 'pharmvar', 'unknown')),
  CONSTRAINT knowledge_genes_method_type CHECK (method_type IS NULL OR method_type IN ('diplotype-table', 'function-pair', 'activity-score', 'allele-carrier', 'quantitative-activity')),
  CONSTRAINT knowledge_genes_phenotypes_array CHECK (jsonb_typeof(phenotypes) = 'array'),
  CONSTRAINT knowledge_genes_copy_number_obj CHECK (copy_number_support IS NULL OR jsonb_typeof(copy_number_support) = 'object'),
  CONSTRAINT knowledge_genes_provenance_obj CHECK (jsonb_typeof(provenance) = 'object')
);
CREATE INDEX knowledge_genes_hgnc_idx ON knowledge_genes (knowledge_set_id, hgnc_id) WHERE hgnc_id IS NOT NULL;

CREATE TABLE knowledge_alleles (
  knowledge_set_id  text NOT NULL,
  gene              text NOT NULL,
  allele            text NOT NULL,
  clinical_function text NOT NULL,
  activity_value    numeric(6, 2),
  PRIMARY KEY (knowledge_set_id, gene, allele),
  CONSTRAINT knowledge_alleles_gene_fk FOREIGN KEY (knowledge_set_id, gene) REFERENCES knowledge_genes (knowledge_set_id, gene) ON DELETE RESTRICT,
  CONSTRAINT knowledge_alleles_activity_nonneg CHECK (activity_value IS NULL OR activity_value >= 0)
);

CREATE TABLE knowledge_guidelines (
  knowledge_set_id  text NOT NULL,
  guideline_id      text NOT NULL,
  schema_version    text NOT NULL,
  drug              text NOT NULL,
  rxcui             text,
  guideline_version text NOT NULL,
  title             text NOT NULL,
  genes             text[] NOT NULL,
  supersedes        text[] NOT NULL,
  cpic_level        text,
  context           jsonb,
  external_refs     jsonb,
  provenance        jsonb NOT NULL,
  signed_by         text[] NOT NULL,
  PRIMARY KEY (knowledge_set_id, guideline_id),
  CONSTRAINT knowledge_guidelines_set_fk FOREIGN KEY (knowledge_set_id) REFERENCES knowledge_sets (id) ON DELETE RESTRICT,
  CONSTRAINT knowledge_guidelines_schema_version CHECK (schema_version IN ('1.2', '1.3', '1.4')),
  CONSTRAINT knowledge_guidelines_genes_nonempty CHECK (cardinality(genes) BETWEEN 1 AND 4),
  CONSTRAINT knowledge_guidelines_cpic_level CHECK (cpic_level IS NULL OR cpic_level IN ('A', 'A/B', 'B', 'C', 'D')),
  CONSTRAINT knowledge_guidelines_context_obj CHECK (context IS NULL OR jsonb_typeof(context) = 'object'),
  CONSTRAINT knowledge_guidelines_refs_arr CHECK (external_refs IS NULL OR jsonb_typeof(external_refs) = 'array'),
  CONSTRAINT knowledge_guidelines_provenance_obj CHECK (jsonb_typeof(provenance) = 'object')
);
CREATE INDEX knowledge_guidelines_rxcui_idx ON knowledge_guidelines (knowledge_set_id, rxcui) WHERE rxcui IS NOT NULL;
CREATE INDEX knowledge_guidelines_drug_idx ON knowledge_guidelines (knowledge_set_id, drug);

CREATE TABLE knowledge_recommendation_cells (
  knowledge_set_id    text NOT NULL,
  guideline_id        text NOT NULL,
  cell_ordinal        integer NOT NULL,
  when_phenotypes     jsonb NOT NULL,
  strength            text NOT NULL,
  verification_state  text NOT NULL,
  origin              text,
  locator             jsonb NOT NULL,
  recommendation_text text,
  implication         text,
  PRIMARY KEY (knowledge_set_id, guideline_id, cell_ordinal),
  CONSTRAINT knowledge_recommendation_cells_guideline_fk FOREIGN KEY (knowledge_set_id, guideline_id)
    REFERENCES knowledge_guidelines (knowledge_set_id, guideline_id) ON DELETE RESTRICT,
  CONSTRAINT knowledge_recommendation_cells_ordinal CHECK (cell_ordinal >= 0),
  CONSTRAINT knowledge_recommendation_cells_when_obj CHECK (jsonb_typeof(when_phenotypes) = 'object'),
  CONSTRAINT knowledge_recommendation_cells_strength CHECK (strength IN ('Strong', 'Moderate', 'Optional', 'No recommendation')),
  CONSTRAINT knowledge_recommendation_cells_verification CHECK (verification_state IN ('unverified', 'verified', 'disputed')),
  CONSTRAINT knowledge_recommendation_cells_origin CHECK (origin IS NULL OR origin IN ('cpic', 'pharmgkb', 'pharmvar', 'unknown')),
  CONSTRAINT knowledge_recommendation_cells_locator_obj CHECK (jsonb_typeof(locator) = 'object'),
  CONSTRAINT knowledge_recommendation_cells_verified_text CHECK (
    (verification_state = 'verified' AND recommendation_text IS NOT NULL)
    OR (verification_state <> 'verified' AND recommendation_text IS NULL AND implication IS NULL)
  )
);

CREATE TABLE knowledge_gene_modifiers (
  modifier_set_id text NOT NULL,
  list_id         text NOT NULL,
  ingredient      text NOT NULL,
  rxcui           text NOT NULL,
  gene            text NOT NULL,
  hgnc_id         text NOT NULL,
  effect          text NOT NULL,
  strength        text NOT NULL,
  origin          text NOT NULL,
  locator         jsonb NOT NULL,
  provenance      jsonb NOT NULL,
  signed_by       text[] NOT NULL,
  PRIMARY KEY (modifier_set_id, list_id, rxcui, gene),
  CONSTRAINT knowledge_gene_modifiers_set_id_format CHECK (modifier_set_id ~ '^[0-9a-f]{64}$'),
  CONSTRAINT knowledge_gene_modifiers_effect CHECK (effect IN ('inhibitor', 'inducer')),
  CONSTRAINT knowledge_gene_modifiers_strength CHECK (strength IN ('strong', 'moderate')),
  CONSTRAINT knowledge_gene_modifiers_origin CHECK (origin IN ('fda', 'unknown')),
  CONSTRAINT knowledge_gene_modifiers_locator_obj CHECK (jsonb_typeof(locator) = 'object'),
  CONSTRAINT knowledge_gene_modifiers_provenance_obj CHECK (jsonb_typeof(provenance) = 'object')
);
CREATE INDEX knowledge_gene_modifiers_rxcui_idx ON knowledge_gene_modifiers (modifier_set_id, rxcui);

REVOKE ALL ON knowledge_sets FROM PUBLIC;
REVOKE ALL ON knowledge_genes FROM PUBLIC;
REVOKE ALL ON knowledge_alleles FROM PUBLIC;
REVOKE ALL ON knowledge_guidelines FROM PUBLIC;
REVOKE ALL ON knowledge_recommendation_cells FROM PUBLIC;
REVOKE ALL ON knowledge_gene_modifiers FROM PUBLIC;

GRANT SELECT ON knowledge_sets, knowledge_genes, knowledge_alleles, knowledge_guidelines, knowledge_recommendation_cells, knowledge_gene_modifiers TO telesphoros_app, telesphoros_worker;
