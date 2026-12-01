# Spec 054: PGx Ontology Schema 1.4 and Zone K PostgreSQL Projection

Date: 2026-11-30

Extends `@telesphoros/cpic-schema` and the backend knowledge loader/engines with schema `1.4` (`context` predicates for indication/population/route, linear copy-number activity scoring via `copyNumberSupport`, `allele-carrier`, `quantitative-activity`, `cpicLevel`, and `externalRefs`) while preserving byte-identical `1.2` and `1.3` behavior. Adds migration `0078_knowledge_zone_k_projection.{up,down}.sql` (`-- compat: expand`) creating global read-only Zone K projection tables (`knowledge_sets`, `knowledge_genes`, `knowledge_alleles`, `knowledge_guidelines`, `knowledge_recommendation_cells`, `knowledge_gene_modifiers`) and `zone-k-projector.ts`. `knowledge/cpic/` remains empty until clinical sign-off and PharmVar licensing clearance.
