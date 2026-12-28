import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { GeneModifierListFile } from '@telesphoros/cpic-schema';
import { Database } from '../../src/db/database';
import { PostgresPgxOntologyRepository } from '../../src/pgx-ontology/pgx-ontology.repository';
import { loadGeneModifiers } from '../../src/services/knowledge/gene-modifier-loader';
import { contentSha256 } from '../../src/services/knowledge/content-hash';
import { loadKnowledge } from '../../src/services/knowledge/knowledge-loader';
import { projectGeneModifiersWithClient, projectKnowledgeSetWithClient } from '../../src/services/knowledge/zone-k-projector';
import { createEphemeralDatabase, type EphemeralDatabase, withAdmin } from '../helpers/database';
import { cleanupTempDirs, signatureBy, tempDir, TEST_SIGNER_KEYS, TEST_SIGNERS, writeJson } from '../helpers/knowledge';

let pg: EphemeralDatabase;
beforeAll(async () => {
  pg = await createEphemeralDatabase();
});
afterAll(async () => {
  await cleanupTempDirs();
  await pg?.drop();
});

describe('PostgreSQL Zone K knowledge projection (migration 0079, spec 054)', () => {
  const [a, b] = TEST_SIGNERS as [(typeof TEST_SIGNERS)[number], (typeof TEST_SIGNERS)[number]];
  const provenance = {
    source: 'SYNTHETIC ZONE K TEST',
    sourceUrl: 'https://example.invalid/zone-k',
    retrievedAt: '2026-11-30',
    sourceVersion: 'v1',
    license: 'cc0-1.0' as const,
    redistribution: 'allowed' as const,
  };

  function signFile<T extends Record<string, unknown>>(file: T) {
    const unsigned = { ...file, review: { status: 'unreviewed' as const } };
    const hash = contentSha256(unsigned as unknown as GeneModifierListFile);
    return {
      ...file,
      review: {
        status: 'reviewed' as const,
        reviewedBy: 'Test Pharmacist',
        reviewedAt: '2026-11-30',
        contentSha256: hash,
        signatures: [signatureBy(a, String(file.id), hash), signatureBy(b, String(file.id), hash)],
      },
    };
  }

  it('projects signed schema 1.4 knowledge and gene modifiers idempotently, hides unverified wording, and enforces read-only app access', async () => {
    const dir = await tempDir();
    await mkdir(join(dir, 'phenotypes'));
    await mkdir(join(dir, 'guidelines'));
    await mkdir(join(dir, 'gene-drug-pairs'));

    await writeJson(
      join(dir, 'phenotypes/genex.json'),
      signFile({
        schemaVersion: '1.4',
        id: 'genex',
        kind: 'gene-phenotype-map',
        synthetic: false,
        provenance,
        gene: 'GENEX',
        hgncId: 'HGNC:900101',
        origin: 'cpic',
        pharmvarVersion: '999.0.0',
        copyNumberSupport: { maxCopies: 4, multiplierMethod: 'linear', copyableAlleles: ['*1'] },
        alleles: [
          { name: '*1', function: 'Normal function', activityValue: 1 },
          { name: '*4', function: 'No function', activityValue: 0 },
        ],
        phenotypes: ['Poor', 'Normal'],
        method: {
          type: 'activity-score',
          ranges: [
            { min: 0, minInclusive: true, max: 0.5, maxInclusive: true, phenotype: 'Poor' },
            { min: 0.5, minInclusive: false, max: 4, maxInclusive: true, phenotype: 'Normal' },
          ],
        },
      }),
    );

    await writeJson(
      join(dir, 'guidelines/drugp-pci.json'),
      signFile({
        schemaVersion: '1.4',
        id: 'drugp-pci',
        kind: 'guideline',
        synthetic: false,
        provenance,
        guidelineVersion: '2026.1',
        title: 'DrugP PCI',
        drug: 'drugp',
        rxcui: '990000101',
        cpicLevel: 'A',
        context: { indication: { system: 'snomed', code: '415070008', label: 'PCI' }, population: 'adult' },
        externalRefs: [{ origin: 'fda', label: 'FDA Label', url: 'https://example.invalid/fda' }],
        genes: ['GENEX'],
        supersedes: [],
        recommendations: [
          {
            when: { GENEX: 'Poor' },
            locator: { table: 'T1', row: 'Poor' },
            verification: { state: 'verified', verifiedBy: 'Test Pharmacist', verifiedAt: '2026-11-30' },
            strength: 'Strong',
            recommendationText: 'Verified guidance wording.',
            implication: 'Reduced activation.',
            origin: 'cpic',
          },
          {
            when: { GENEX: 'Normal' },
            locator: { table: 'T1', row: 'Normal' },
            verification: { state: 'unverified' },
            strength: 'Optional',
            recommendationText: 'MUST NOT BE PROJECTED.',
            origin: 'cpic',
          },
        ],
      }),
    );

    const modDir = await tempDir();
    const modList = signFile({
      schemaVersion: '1.3',
      id: 'fda-test-modifiers',
      kind: 'gene-modifier-list',
      synthetic: false,
      provenance: { ...provenance, license: 'us-government-work' as const },
      origin: 'fda',
      entries: [
        {
          ingredient: 'drugm',
          rxcui: '990000201',
          gene: 'GENEX',
          hgncId: 'HGNC:900101',
          effect: 'inhibitor',
          strength: 'strong',
          locator: { table: 'FDA Table 1', row: 'drugm' },
        },
      ],
    }) as unknown as GeneModifierListFile;
    await writeJson(join(modDir, 'fda-test-modifiers.json'), modList);

    const knowledge = await loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    const modifiers = await loadGeneModifiers({ directory: modDir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });

    await withAdmin(pg.adminUrl, async (c) => {
      await projectKnowledgeSetWithClient(c, knowledge);
      await projectKnowledgeSetWithClient(c, knowledge); // idempotent second run
      await projectGeneModifiersWithClient(c, modifiers, [modList]);
      await projectGeneModifiersWithClient(c, modifiers, [modList]); // idempotent second run
    });

    // Application role can read all Zone K tables, sees NULL text on unverified cell, and cannot mutate any Zone K table
    await withAdmin(pg.appUrl, async (c) => {
      const sets = await c.query('SELECT id, schema_version, mode, all_reviewed, guideline_count FROM knowledge_sets WHERE id = $1', [knowledge.id]);
      expect(sets.rows).toEqual([{ id: knowledge.id, schema_version: '1.4', mode: 'production', all_reviewed: true, guideline_count: 1 }]);

      const alleles = await c.query('SELECT allele, activity_value FROM knowledge_alleles WHERE knowledge_set_id = $1 ORDER BY allele', [knowledge.id]);
      expect(alleles.rows).toEqual([
        { allele: '*1', activity_value: '1.00' },
        { allele: '*4', activity_value: '0.00' },
      ]);

      const cells = await c.query(
        'SELECT cell_ordinal, verification_state, recommendation_text, implication FROM knowledge_recommendation_cells WHERE knowledge_set_id = $1 ORDER BY cell_ordinal',
        [knowledge.id],
      );
      expect(cells.rows).toEqual([
        { cell_ordinal: 0, verification_state: 'verified', recommendation_text: 'Verified guidance wording.', implication: 'Reduced activation.' },
        { cell_ordinal: 1, verification_state: 'unverified', recommendation_text: null, implication: null },
      ]);

      const mods = await c.query('SELECT ingredient, effect, strength, signed_by FROM knowledge_gene_modifiers WHERE modifier_set_id = $1', [modifiers.id]);
      expect(mods.rows).toEqual([{ ingredient: 'drugm', effect: 'inhibitor', strength: 'strong', signed_by: ['test-signer-a', 'test-signer-b'] }]);

      await expect(
        c.query(
          `INSERT INTO knowledge_sets (id, schema_version, mode, contains_synthetic, all_reviewed, file_count, guideline_count) VALUES ($1, '1.4', 'production', false, true, 0, 0)`,
          ['b'.repeat(64)],
        ),
      ).rejects.toThrow();
      await expect(c.query(`UPDATE knowledge_guidelines SET title = 'tampered' WHERE knowledge_set_id = $1`, [knowledge.id])).rejects.toThrow();
      await expect(c.query(`DELETE FROM knowledge_sets WHERE id = $1`, [knowledge.id])).rejects.toThrow();
    });

    // DB CHECK constraint also rejects unverified cell text even as admin/migrator
    await withAdmin(pg.adminUrl, async (c) => {
      await expect(
        c.query(
          `INSERT INTO knowledge_recommendation_cells (knowledge_set_id, guideline_id, cell_ordinal, when_phenotypes, strength, verification_state, locator, recommendation_text)
           VALUES ($1, 'drugp-pci', 99, '{"GENEX":"Poor"}'::jsonb, 'Strong', 'disputed', '{"table":"T1","row":"Poor"}'::jsonb, 'leaked')`,
          [knowledge.id],
        ),
      ).rejects.toThrow();
    });
  });

  it('projects schema 1.5 cells with when_predicates and selects the newest modifier set by projected_at rather than SHA-256 order (0086)', async () => {
    const dir = await tempDir();
    await mkdir(join(dir, 'phenotypes'));
    await mkdir(join(dir, 'guidelines'));
    await mkdir(join(dir, 'gene-drug-pairs'));

    await writeJson(
      join(dir, 'phenotypes/g15.json'),
      signFile({
        schemaVersion: '1.5',
        id: 'g15',
        kind: 'gene-phenotype-map',
        synthetic: false,
        provenance,
        gene: 'G15',
        hgncId: 'HGNC:900150',
        origin: 'cpic',
        pharmvarVersion: '1.5.0',
        alleles: [{ name: '*1', function: 'Normal function', activityValue: 1 }],
        phenotypes: ['Normal'],
        method: { type: 'activity-score', ranges: [{ min: 0, minInclusive: true, max: 2, maxInclusive: true, phenotype: 'Normal' }] },
      }),
    );

    await writeJson(
      join(dir, 'guidelines/drug15.json'),
      signFile({
        schemaVersion: '1.5',
        id: 'drug15',
        kind: 'guideline',
        synthetic: false,
        provenance,
        guidelineVersion: '2026.5',
        title: 'Drug15 Schema 1.5',
        drug: 'drug15',
        rxcui: '990000150',
        cpicLevel: 'A',
        genes: ['G15'],
        supersedes: [],
        recommendations: [
          {
            when: { G15: 'Normal' },
            whenPredicates: { ageYears: { min: 18, minInclusive: true } },
            locator: { table: 'T1', row: 'Normal-adult' },
            verification: { state: 'verified', verifiedBy: 'Test Pharmacist', verifiedAt: '2026-12-28' },
            strength: 'Strong',
            recommendationText: 'Adult schema 1.5 guidance.',
            origin: 'cpic',
          },
          {
            when: { G15: 'Normal' },
            whenPredicates: { ageYears: { max: 18, maxInclusive: false } },
            locator: { table: 'T1', row: 'Normal-ped' },
            verification: { state: 'unverified' },
            strength: 'Optional',
            recommendationText: 'UNVERIFIED_PED_TEXT',
            origin: 'cpic',
          },
        ],
      }),
    );

    const knowledge15 = await loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    const olderHash = 'f'.repeat(64);
    const newerHash = '0'.repeat(64);

    await withAdmin(pg.adminUrl, async (c) => {
      await projectKnowledgeSetWithClient(c, knowledge15);
      // Seed an older modifier set with a lexicographically LARGER hash, then a newer set with a smaller hash.
      // Use now()-relative timestamps so both rows sort strictly after any earlier test's DEFAULT now() rows.
      await c.query(
        `INSERT INTO knowledge_modifier_sets (id, projected_at)
         VALUES ($1, now() + interval '1 hour'), ($2, now() + interval '2 hours')
         ON CONFLICT (id) DO NOTHING`,
        [olderHash, newerHash],
      );
      await c.query(
        `INSERT INTO knowledge_gene_modifiers (modifier_set_id, list_id, ingredient, rxcui, gene, hgnc_id, effect, strength, origin, locator, provenance, signed_by)
         VALUES
           ($1, 'list-old', 'olddrug', '990001', 'G15', 'HGNC:900150', 'inhibitor', 'strong', 'fda', '{}'::jsonb, '{}'::jsonb, ARRAY['signer-a']),
           ($2, 'list-new', 'newdrug', '990002', 'G15', 'HGNC:900150', 'inhibitor', 'moderate', 'fda', '{}'::jsonb, '{}'::jsonb, ARRAY['signer-a'])`,
        [olderHash, newerHash],
      );
    });

    const db = new Database({ url: pg.appUrl, ssl: 'disable', max: 2 });
    try {
      const repo = new PostgresPgxOntologyRepository(db);
      const snapshot = await repo.getActiveSnapshot();
      expect(snapshot?.knowledgeSetId).toBe(knowledge15.id);
      expect(snapshot?.modifierSetId).toBe(newerHash);
      expect(snapshot?.modifiers.map((m) => m.ingredient)).toEqual(['newdrug']);
      const cells = snapshot?.guidelines[0]?.recommendations ?? [];
      expect(cells[0]?.whenPredicates).toEqual({ ageYears: { min: 18, minInclusive: true } });
      expect(cells[1]?.whenPredicates).toEqual({ ageYears: { max: 18, maxInclusive: false } });
      expect(cells[1]?.recommendationText).toBeNull();
    } finally {
      await db.onModuleDestroy();
    }
  });
});
