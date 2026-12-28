import type { GeneMapFile, GeneModifierListFile, GuidelineFile } from '@telesphoros/cpic-schema';
import type { GeneModifierSet } from '../../gene-modifiers/gene-modifier-set';
import type { KnowledgeSet } from './knowledge-set';

/** Minimal parameterized SQL client contract (satisfied by `pg.Client` and `pg.PoolClient`). */
export interface ZoneKSqlClient {
  query(text: string, values?: readonly unknown[]): Promise<unknown>;
}

function highestSchemaVersion(maps: readonly GeneMapFile[], guidelines: readonly GuidelineFile[]): string {
  const versions = [...maps, ...guidelines].map((file) => file.schemaVersion);
  if (versions.includes('1.5')) return '1.5';
  if (versions.includes('1.4')) return '1.4';
  if (versions.includes('1.3')) return '1.3';
  return '1.2';
}

/**
 * Projects a validated `KnowledgeSet` into the global read-only PostgreSQL Zone K tables (migration 0079, spec 054).
 * Runs idempotently on `knowledge_set_id` inside the caller's client/transaction (typically the migrator/admin role).
 * Unverified or disputed guideline cells store NULL for `recommendation_text` and `implication`.
 */
export async function projectKnowledgeSetWithClient(client: ZoneKSqlClient, knowledge: KnowledgeSet): Promise<void> {
  const maps = knowledge.allGeneMaps();
  const guidelines = knowledge.allGuidelines();
  const signersByKey = new Map(knowledge.files.map((info) => [`${info.kind}:${info.id}`, info.signedBy ?? []] as const));

  await client.query(
    `INSERT INTO knowledge_sets (id, schema_version, mode, contains_synthetic, all_reviewed, file_count, guideline_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO NOTHING`,
    [knowledge.id, highestSchemaVersion(maps, guidelines), knowledge.mode, knowledge.containsSynthetic, knowledge.allReviewed, knowledge.files.length, knowledge.guidelineCount],
  );

  for (const map of maps) {
    const signedBy = signersByKey.get(`gene-phenotype-map:${map.id}`) ?? [];
    await client.query(
      `INSERT INTO knowledge_genes (
         knowledge_set_id, gene, file_id, schema_version, hgnc_id, pharmvar_version, origin, method_type,
         phenotypes, copy_number_support, provenance, signed_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12)
       ON CONFLICT (knowledge_set_id, gene) DO NOTHING`,
      [
        knowledge.id,
        map.gene,
        map.id,
        map.schemaVersion,
        map.hgncId ?? null,
        map.pharmvarVersion ?? null,
        map.origin ?? null,
        map.method?.type ?? null,
        JSON.stringify(map.phenotypes),
        map.copyNumberSupport ? JSON.stringify(map.copyNumberSupport) : null,
        JSON.stringify(map.provenance),
        signedBy,
      ],
    );

    for (const allele of map.alleles ?? []) {
      await client.query(
        `INSERT INTO knowledge_alleles (knowledge_set_id, gene, allele, clinical_function, activity_value)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (knowledge_set_id, gene, allele) DO NOTHING`,
        [knowledge.id, map.gene, allele.name, allele.function, allele.activityValue ?? null],
      );
    }
  }

  for (const guideline of guidelines) {
    const signedBy = signersByKey.get(`guideline:${guideline.id}`) ?? [];
    await client.query(
      `INSERT INTO knowledge_guidelines (
         knowledge_set_id, guideline_id, schema_version, drug, rxcui, guideline_version, title, genes, supersedes,
         cpic_level, context, external_refs, provenance, signed_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14)
       ON CONFLICT (knowledge_set_id, guideline_id) DO NOTHING`,
      [
        knowledge.id,
        guideline.id,
        guideline.schemaVersion,
        guideline.drug,
        guideline.rxcui ?? null,
        guideline.guidelineVersion,
        guideline.title,
        guideline.genes,
        guideline.supersedes,
        guideline.cpicLevel ?? null,
        guideline.context ? JSON.stringify(guideline.context) : null,
        guideline.externalRefs ? JSON.stringify(guideline.externalRefs) : null,
        JSON.stringify(guideline.provenance),
        signedBy,
      ],
    );

    for (const [ordinal, row] of guideline.recommendations.entries()) {
      const verified = row.verification.state === 'verified';
      await client.query(
        `INSERT INTO knowledge_recommendation_cells (
           knowledge_set_id, guideline_id, cell_ordinal, when_phenotypes, when_predicates, strength, verification_state,
           origin, locator, recommendation_text, implication
         )
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9::jsonb, $10, $11)
         ON CONFLICT (knowledge_set_id, guideline_id, cell_ordinal) DO NOTHING`,
        [
          knowledge.id,
          guideline.id,
          ordinal,
          JSON.stringify(row.when),
          row.whenPredicates ? JSON.stringify(row.whenPredicates) : null,
          row.strength,
          row.verification.state,
          row.origin ?? null,
          JSON.stringify(row.locator),
          verified ? row.recommendationText : null,
          verified ? (row.implication ?? null) : null,
        ],
      );
    }
  }
}

/**
 * Projects validated gene-modifier lists into `knowledge_gene_modifiers` idempotently.
 * Each modifier row records its list's origin, provenance, and verified signer ids.
 */
export async function projectGeneModifiersWithClient(client: ZoneKSqlClient, modifierSet: GeneModifierSet, lists: readonly GeneModifierListFile[]): Promise<void> {
  const listById = new Map(lists.map((list) => [list.id, list] as const));
  const infoById = new Map(modifierSet.files.map((info) => [info.id, info] as const));

  await client.query(
    `INSERT INTO knowledge_modifier_sets (id)
     VALUES ($1)
     ON CONFLICT (id) DO NOTHING`,
    [modifierSet.id],
  );

  for (const modifier of modifierSet.allModifiers()) {
    const sourceList = listById.get(modifier.listId);
    if (!sourceList) throw new Error(`Missing source GeneModifierListFile for list "${modifier.listId}".`);
    const signedBy = infoById.get(modifier.listId)?.signedBy ?? [];
    await client.query(
      `INSERT INTO knowledge_gene_modifiers (
         modifier_set_id, list_id, ingredient, rxcui, gene, hgnc_id, effect, strength, origin, locator, provenance, signed_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)
       ON CONFLICT (modifier_set_id, list_id, rxcui, gene) DO NOTHING`,
      [
        modifierSet.id,
        modifier.listId,
        modifier.ingredient,
        modifier.rxcui,
        modifier.gene,
        modifier.hgncId,
        modifier.effect,
        modifier.strength,
        sourceList.origin,
        JSON.stringify(modifier.locator),
        JSON.stringify(sourceList.provenance),
        signedBy,
      ],
    );
  }
}
