import { resolve } from 'node:path';
import { ALLOWLISTED_PGX_GENES } from '@telesphoros/fhir-utils';
import { BUNDLED_THERAPEUTIC_CLASSES } from '@telesphoros/shared-types';
import { loadGeneModifiers } from '../services/knowledge/gene-modifier-loader';
import { loadKnowledge } from '../services/knowledge/knowledge-loader';
import type { PgxOntologyRepository, PgxOntologyZoneKSnapshot } from './pgx-ontology.repository';
import { PgxOntologyService } from './pgx-ontology.service';

const REPO_ROOT = resolve(__dirname, '..', '..', '..', '..');
const ONTOLOGY_PACK_DIR = resolve(REPO_ROOT, 'data/fixtures/knowledge/synthetic-pgx-ontology');
const MODIFIERS_DIR = resolve(REPO_ROOT, 'data/fixtures/knowledge/synthetic-modifiers');

function emptyRepo(): PgxOntologyRepository {
  return {
    getActiveSnapshot: async () => null,
  };
}

describe('PgxOntologyService', () => {
  it('merges allowlisted PGx genes, therapeutic classes, Schema 1.4 pack, and gene modifiers', async () => {
    const knowledge = await loadKnowledge({ directory: ONTOLOGY_PACK_DIR, mode: 'non-production', signerKeys: new Map() });
    const modifiers = await loadGeneModifiers({ directory: MODIFIERS_DIR, mode: 'non-production', signerKeys: new Map() });
    const service = new PgxOntologyService(emptyRepo(), knowledge, undefined, modifiers);

    const overview = await service.getOverview();
    expect(overview.source).toBe('memory-knowledge');
    expect(overview.counts.allowlistedGenes).toBe(ALLOWLISTED_PGX_GENES.length);
    expect(overview.counts.therapeuticClasses).toBe(BUNDLED_THERAPEUTIC_CLASSES.length);
    expect(overview.counts.loadedGenes).toBe(9);
    expect(overview.counts.guidelines).toBe(10);
    expect(overview.counts.heldCells).toBe(1);
    expect(overview.counts.modifiers).toBeGreaterThan(0);

    const cyp2d6 = overview.genes.find((g) => g.symbol === 'CYP2D6');
    expect(cyp2d6?.allowlisted).toBe(true);
    expect(cyp2d6?.methodType).toBe('activity-score');
    expect(cyp2d6?.copyNumberSupport).toEqual({
      maxCopies: 4,
      multiplierMethod: 'linear',
      copyableAlleles: ['*1', '*2', '*10', '*41'],
    });

    const hlaB = overview.genes.find((g) => g.symbol === 'HLA-B');
    expect(hlaB?.methodType).toBe('allele-carrier');

    const g6pd = overview.genes.find((g) => g.symbol === 'G6PD');
    expect(g6pd?.methodType).toBe('quantitative-activity');

    const antiplatelets = overview.therapeuticClasses.find((c) => c.id === 'antiplatelets-p2y12');
    const clopidogrel = antiplatelets?.drugs.find((d) => d.name === 'clopidogrel');
    expect([...(clopidogrel?.guidelineIds ?? [])].sort()).toEqual(['clopidogrel-cyp2c19-pci', 'clopidogrel-cyp2c19-stroke']);
  });

  it('filters lookup by therapeuticClass, drug, and Schema 1.4 clinical context', async () => {
    const knowledge = await loadKnowledge({ directory: ONTOLOGY_PACK_DIR, mode: 'non-production', signerKeys: new Map() });
    const service = new PgxOntologyService(emptyRepo(), knowledge, undefined, undefined);

    const byClass = await service.lookup({ therapeuticClass: 'antiplatelets-p2y12' });
    expect(byClass.guidelines.map((g) => g.id).sort()).toEqual(['clopidogrel-cyp2c19-pci', 'clopidogrel-cyp2c19-stroke']);

    const pciOnly = await service.lookup({ drug: 'clopidogrel', indicationCode: '415070008' });
    expect(pciOnly.guidelines.map((g) => g.id)).toEqual(['clopidogrel-cyp2c19-pci']);

    const strokeOnly = await service.lookup({ drug: 'clopidogrel', indicationCode: 'I63' });
    expect(strokeOnly.guidelines.map((g) => g.id)).toEqual(['clopidogrel-cyp2c19-stroke']);
  });

  it('never exposes recommendationText or implication for unverified cells', async () => {
    const knowledge = await loadKnowledge({ directory: ONTOLOGY_PACK_DIR, mode: 'non-production', signerKeys: new Map() });
    const service = new PgxOntologyService(emptyRepo(), knowledge, undefined, undefined);

    const result = await service.lookup({ drug: 'omeprazole' });
    expect(result.guidelines).toHaveLength(1);
    const omeprazole = result.guidelines[0]!;
    expect(omeprazole.verifiedCellCount).toBe(4);
    expect(omeprazole.heldCellCount).toBe(1);

    const poor = omeprazole.recommendations.find((c) => c.when.CYP2C19 === 'Poor Metabolizer');
    expect(poor).toBeDefined();
    expect(poor?.verificationState).toBe('unverified');
    expect(poor?.recommendationText).toBeNull();
    expect(poor?.implication).toBeNull();

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('SYNTHETIC_UNVERIFIED_SECRET_WORDING_DO_NOT_EXPOSE');
    expect(serialized).not.toContain('SYNTHETIC_UNVERIFIED_IMPLICATION_DO_NOT_EXPOSE');
  });

  it('prefers projected Zone K PostgreSQL snapshot when present', async () => {
    const snapshot: PgxOntologyZoneKSnapshot = {
      knowledgeSetId: 'zk-set-1',
      mode: 'non-production',
      containsSynthetic: true,
      projectedAt: '2026-12-06T00:00:00.000Z',
      genes: [
        {
          gene: 'CYP2C19',
          hgncId: 'syn-hgnc-cyp2c19',
          pharmvarVersion: 'syn-pharmvar-cyp2c19-1',
          methodType: 'function-pair',
          copyNumberSupport: null,
          phenotypes: ['Normal Metabolizer', 'Poor Metabolizer'],
          alleleCount: 4,
        },
      ],
      guidelines: [
        {
          id: 'omeprazole-cyp2c19',
          title: 'Projected Zone K omeprazole',
          drug: 'omeprazole',
          rxcui: 'syn-rxcui-omeprazole',
          guidelineVersion: 'synthetic-ontology-1',
          cpicLevel: 'A',
          context: { population: 'all', route: ['oral'] },
          genes: ['CYP2C19'],
          supersedes: [],
          externalRefs: [],
          recommendations: [
            {
              when: { CYP2C19: 'Normal Metabolizer' },
              locator: { table: 'T1', row: 'NM' },
              verificationState: 'verified',
              verifiedBy: 'QA',
              verifiedAt: '2026-12-06',
              disputeNote: null,
              strength: 'Strong',
              recommendationText: 'Verified Zone K guidance.',
              implication: null,
              origin: 'unknown',
            },
            {
              when: { CYP2C19: 'Poor Metabolizer' },
              locator: { table: 'T1', row: 'PM' },
              verificationState: 'disputed',
              verifiedBy: null,
              verifiedAt: null,
              disputeNote: 'Pending review',
              strength: 'Moderate',
              recommendationText: 'SHOULD_BE_REDACTED',
              implication: 'SHOULD_ALSO_BE_REDACTED',
              origin: 'unknown',
            },
          ],
        },
      ],
      modifiers: [],
    };
    const service = new PgxOntologyService({ getActiveSnapshot: async () => snapshot }, undefined, undefined, undefined);

    const overview = await service.getOverview();
    expect(overview.source).toBe('zone-k-postgres');
    expect(overview.knowledgeSet?.id).toBe('zk-set-1');

    const lookup = await service.lookup({ drug: 'omeprazole' });
    expect(lookup.source).toBe('zone-k-postgres');
    const disputed = lookup.guidelines[0]?.recommendations.find((r) => r.when.CYP2C19 === 'Poor Metabolizer');
    expect(disputed?.recommendationText).toBeNull();
    expect(disputed?.implication).toBeNull();
    expect(JSON.stringify(lookup)).not.toContain('SHOULD_BE_REDACTED');
  });

  it('filters lookup deterministically by exact rxcui and indicationSystem without fuzzy fallback', async () => {
    const knowledge = await loadKnowledge({ directory: ONTOLOGY_PACK_DIR, mode: 'non-production', signerKeys: new Map() });
    const modifiers = await loadGeneModifiers({ directory: MODIFIERS_DIR, mode: 'non-production', signerKeys: new Map() });
    const service = new PgxOntologyService(emptyRepo(), knowledge, undefined, modifiers);

    const pciByCode = await service.lookup({ rxcui: 'syn-rxcui-clopidogrel', indicationSystem: 'snomed', indicationCode: '415070008' });
    expect(pciByCode.guidelines.map((g) => g.id)).toEqual(['clopidogrel-cyp2c19-pci']);
    expect(pciByCode.guidelines[0]?.cpicLevel).toBe('A');
    expect(pciByCode.guidelines[0]?.externalRefs.length).toBeGreaterThan(0);
    expect(pciByCode.genes.map((g) => g.symbol)).toEqual(['CYP2C19']);

    const strokeBySystem = await service.lookup({ rxcui: 'syn-rxcui-clopidogrel', indicationSystem: 'icd10' });
    expect(strokeBySystem.guidelines.map((g) => g.id)).toEqual(['clopidogrel-cyp2c19-stroke']);

    // Mismatched system + code must return empty, never cross code systems.
    const wrongSystem = await service.lookup({ rxcui: 'syn-rxcui-clopidogrel', indicationSystem: 'icd10', indicationCode: '415070008' });
    expect(wrongSystem.guidelines).toEqual([]);
    expect(wrongSystem.genes).toEqual([]);

    // Unknown valid-form rxcui returns empty across guidelines, genes, classes, and modifiers.
    const unknown = await service.lookup({ rxcui: '999999999' });
    expect(unknown.guidelines).toEqual([]);
    expect(unknown.genes).toEqual([]);
    expect(unknown.therapeuticClasses).toEqual([]);
    expect(unknown.modifiers).toEqual([]);

    // Exact modifier rxcui match
    const sampleModifier = modifiers.allModifiers()[0]!;
    const modLookup = await service.lookup({ rxcui: sampleModifier.rxcui });
    expect(modLookup.modifiers.length).toBeGreaterThan(0);
    expect(modLookup.modifiers.every((m) => m.rxcui === sampleModifier.rxcui)).toBe(true);
  });
});
