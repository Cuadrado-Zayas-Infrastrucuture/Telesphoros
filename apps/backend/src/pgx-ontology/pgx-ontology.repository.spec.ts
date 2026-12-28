import type { Database } from '../db/database';
import { PostgresPgxOntologyRepository } from './pgx-ontology.repository';

interface QueryCall {
  sql: string;
  params?: readonly unknown[];
}

function makeFakeDb(handlers: (sql: string, params?: readonly unknown[]) => { rows: Record<string, unknown>[] }) {
  const calls: QueryCall[] = [];
  const db = {
    withCatalog: async <T>(fn: (client: { query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }) => Promise<T>) =>
      fn({
        query: async (sql: string, params?: readonly unknown[]) => {
          calls.push({ sql, params });
          return handlers(sql, params);
        },
      }),
  } as unknown as Database;
  return { db, calls };
}

describe('PostgresPgxOntologyRepository', () => {
  it('scopes knowledge_alleles by knowledge_set_id, reads active modifier set from knowledge_modifier_sets, preserves whenPredicates, and caches unchanged snapshots', async () => {
    let activeKnowledgeId: string | null = 'a'.repeat(64);
    let activeModifierId: string | null = '1'.repeat(64);

    const { db, calls } = makeFakeDb((sql) => {
      if (sql.includes('AS knowledge_set_id')) {
        return { rows: [{ knowledge_set_id: activeKnowledgeId, modifier_set_id: activeModifierId }] };
      }
      if (sql.includes('FROM knowledge_sets')) {
        return {
          rows: [{ id: activeKnowledgeId, mode: 'non-production', contains_synthetic: true, projected_at: '2026-12-28T00:00:00.000Z' }],
        };
      }
      if (sql.includes('FROM knowledge_genes')) {
        return {
          rows: [
            {
              gene: 'CYP2D6',
              hgnc_id: 'HGNC:2625',
              pharmvar_version: '6.2',
              method_type: 'activity-score',
              copy_number_support: null,
              phenotypes: ['Poor Metabolizer'],
              allele_count: 2,
            },
          ],
        };
      }
      if (sql.includes('FROM knowledge_guidelines')) {
        return {
          rows: [
            {
              guideline_id: 'codeine-cyp2d6',
              drug: 'codeine',
              rxcui: '2670',
              guideline_version: '2026.1',
              title: 'Codeine',
              genes: ['CYP2D6'],
              supersedes: [],
              cpic_level: 'A',
              context: null,
              external_refs: [],
            },
          ],
        };
      }
      if (sql.includes('FROM knowledge_recommendation_cells')) {
        return {
          rows: [
            {
              guideline_id: 'codeine-cyp2d6',
              when_phenotypes: { CYP2D6: 'Poor Metabolizer' },
              when_predicates: { ageYears: { min: 18, minInclusive: true } },
              strength: 'Strong',
              verification_state: 'verified',
              origin: 'cpic',
              locator: { table: 'T1', row: 'PM' },
              recommendation_text: 'Avoid codeine.',
              implication: 'No analgesic effect.',
            },
            {
              guideline_id: 'codeine-cyp2d6',
              when_phenotypes: { CYP2D6: 'Normal Metabolizer' },
              when_predicates: { weightKg: { max: 40, maxInclusive: true } },
              strength: 'Optional',
              verification_state: 'unverified',
              origin: 'cpic',
              locator: { table: 'T1', row: 'NM-ped' },
              recommendation_text: 'SHOULD_NOT_LEAK',
              implication: 'SHOULD_NOT_LEAK',
            },
          ],
        };
      }
      if (sql.includes('FROM knowledge_gene_modifiers')) {
        return {
          rows: [
            {
              list_id: 'fda-1',
              ingredient: 'fluoxetine',
              rxcui: '4493',
              gene: 'CYP2D6',
              hgnc_id: 'HGNC:2625',
              effect: 'inhibitor',
              strength: 'strong',
              provenance: { source: 'FDA', sourceUrl: 'https://example.invalid', sourceVersion: '1' },
            },
          ],
        };
      }
      return { rows: [] };
    });

    const repo = new PostgresPgxOntologyRepository(db);

    const first = await repo.getActiveSnapshot();
    expect(first).not.toBeNull();
    expect(first?.knowledgeSetId).toBe('a'.repeat(64));
    expect(first?.modifierSetId).toBe('1'.repeat(64));
    expect(first?.guidelines[0]?.recommendations[0]?.whenPredicates).toEqual({ ageYears: { min: 18, minInclusive: true } });
    expect(first?.guidelines[0]?.recommendations[1]?.whenPredicates).toEqual({ weightKg: { max: 40, maxInclusive: true } });
    expect(first?.guidelines[0]?.recommendations[1]?.recommendationText).toBeNull();
    expect(first?.guidelines[0]?.recommendations[1]?.implication).toBeNull();

    // Verify alleles subquery filters by knowledge_set_id = $1 and modifier lookup uses knowledge_modifier_sets.
    const geneQuery = calls.find((c) => c.sql.includes('FROM knowledge_genes'))?.sql ?? '';
    expect(geneQuery).toMatch(/FROM knowledge_alleles\s+WHERE knowledge_set_id = \$1/);
    const headQuery = calls[0]?.sql ?? '';
    expect(headQuery).toContain('FROM knowledge_modifier_sets ORDER BY projected_at DESC, id DESC LIMIT 1');
    expect(calls.some((c) => c.sql.includes('GROUP BY modifier_set_id'))).toBe(false);

    const coldCount = calls.length;
    expect(coldCount).toBe(6);

    // Second call with unchanged heads hits the immutable cache with a single lightweight head lookup.
    const second = await repo.getActiveSnapshot();
    expect(second).toBe(first);
    expect(calls.length).toBe(coldCount + 1);

    // Updating only the active modifier set invalidates the cache and reloads.
    activeModifierId = '0'.repeat(64);
    const third = await repo.getActiveSnapshot();
    expect(third).not.toBe(first);
    expect(third?.modifierSetId).toBe('0'.repeat(64));
    expect(calls.length).toBe(coldCount + 1 + 6);

    // Empty Zone K clears cache and returns null.
    activeKnowledgeId = null;
    expect(await repo.getActiveSnapshot()).toBeNull();
  });
});
