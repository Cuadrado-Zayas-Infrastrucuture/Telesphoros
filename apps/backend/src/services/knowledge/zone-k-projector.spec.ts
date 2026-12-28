import type { GeneMapFile, GeneModifierListFile, GuidelineFile } from '@telesphoros/cpic-schema';
import type { GeneModifierSet } from '../../gene-modifiers/gene-modifier-set';
import type { KnowledgeSet } from './knowledge-set';
import { projectGeneModifiersWithClient, projectKnowledgeSetWithClient, type ZoneKSqlClient } from './zone-k-projector';

describe('zone-k-projector', () => {
  it('projects schema 1.5 knowledge sets with cell when_predicates and inserts knowledge_modifier_sets parent rows', async () => {
    const queries: Array<{ sql: string; values?: readonly unknown[] }> = [];
    const client: ZoneKSqlClient = {
      query: async (sql, values) => {
        queries.push({ sql, values });
        return { rows: [] };
      },
    };

    const provenance = {
      source: 'SYNTHETIC TEST',
      sourceUrl: 'https://example.invalid',
      retrievedAt: '2026-12-28',
      sourceVersion: '1',
      license: 'cc0-1.0' as const,
      redistribution: 'allowed' as const,
    };

    const geneMap = {
      schemaVersion: '1.5',
      id: 'genex',
      kind: 'gene-phenotype-map',
      synthetic: true,
      provenance,
      gene: 'GENEX',
      phenotypes: ['Normal'],
      alleles: [{ name: '*1', function: 'Normal function', activityValue: 1 }],
      method: { type: 'activity-score', ranges: [{ min: 0, minInclusive: true, max: 2, maxInclusive: true, phenotype: 'Normal' }] },
      review: { status: 'unreviewed' },
    } as unknown as GeneMapFile;

    const guideline = {
      schemaVersion: '1.5',
      id: 'drugx-genex',
      kind: 'guideline',
      synthetic: true,
      provenance,
      guidelineVersion: '2026.2',
      title: 'DrugX',
      drug: 'drugx',
      rxcui: '12345',
      genes: ['GENEX'],
      supersedes: [],
      recommendations: [
        {
          when: { GENEX: 'Normal' },
          whenPredicates: { weightKg: { min: 40, minInclusive: true } },
          locator: { table: 'T1', row: 'Normal' },
          verification: { state: 'verified', verifiedBy: 'QA', verifiedAt: '2026-12-28' },
          strength: 'Strong',
          recommendationText: 'Verified guidance.',
          implication: 'Standard.',
          origin: 'cpic',
        },
      ],
      review: { status: 'unreviewed' },
    } as unknown as GuidelineFile;

    const knowledge = {
      id: 'a'.repeat(64),
      mode: 'non-production',
      containsSynthetic: true,
      allReviewed: false,
      files: [],
      guidelineCount: 1,
      allGeneMaps: () => [geneMap],
      allGuidelines: () => [guideline],
    } as unknown as KnowledgeSet;

    await projectKnowledgeSetWithClient(client, knowledge);

    const setInsert = queries.find((q) => q.sql.includes('INSERT INTO knowledge_sets'));
    expect(setInsert?.values?.[1]).toBe('1.5');

    const cellInsert = queries.find((q) => q.sql.includes('INSERT INTO knowledge_recommendation_cells'));
    expect(cellInsert?.sql).toContain('when_predicates');
    expect(cellInsert?.values?.[4]).toBe(JSON.stringify({ weightKg: { min: 40, minInclusive: true } }));

    const modList = {
      schemaVersion: '1.3',
      id: 'mod-list-1',
      kind: 'gene-modifier-list',
      synthetic: true,
      provenance,
      origin: 'fda',
      entries: [],
      review: { status: 'unreviewed' },
    } as unknown as GeneModifierListFile;

    const modifierSet = {
      id: 'b'.repeat(64),
      files: [{ id: 'mod-list-1', signedBy: ['signer-a'] }],
      allModifiers: () => [
        {
          listId: 'mod-list-1',
          ingredient: 'fluoxetine',
          rxcui: '4493',
          gene: 'CYP2D6',
          hgncId: 'HGNC:2625',
          effect: 'inhibitor',
          strength: 'strong',
          locator: { table: 'T1', row: 'fluoxetine' },
          provenance,
        },
      ],
    } as unknown as GeneModifierSet;

    await projectGeneModifiersWithClient(client, modifierSet, [modList]);

    const parentIdx = queries.findIndex((q) => q.sql.includes('INSERT INTO knowledge_modifier_sets'));
    const childIdx = queries.findIndex((q) => q.sql.includes('INSERT INTO knowledge_gene_modifiers'));
    expect(parentIdx).toBeGreaterThanOrEqual(0);
    expect(childIdx).toBeGreaterThan(parentIdx);
    expect(queries[parentIdx]?.values).toEqual(['b'.repeat(64)]);
  });
});
