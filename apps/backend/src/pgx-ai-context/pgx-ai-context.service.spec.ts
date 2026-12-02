import { AI_PGX_CONTEXT_VERSION, PGX_CONTEXT_SENSORS } from '@telesphoros/ai-service';
import type { GeneMapFile, GuidelineFile } from '@telesphoros/cpic-schema';
import { CLINICAL_USE, type GenomicProfileDto } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import type { GenomicProfileService } from '../genomic-profile/genomic-profile.service';
import { KnowledgeSet } from '../services/knowledge/knowledge-set';
import { PgxAiContextService } from './pgx-ai-context.service';

const PATIENT_ID = '11111111-1111-4111-8111-111111111111';
const EVAL_ID = '22222222-2222-4222-8222-222222222222';
const REPORT_ID = '33333333-3333-4333-8333-333333333333';
const RESULT_ID = '44444444-4444-4444-8444-444444444444';

const PRINCIPAL: Principal = {
  sub: 'clinician-1',
  tenantId: 'tenant-1',
  roles: ['clinician'],
};

function makeKnowledge(): KnowledgeSet {
  const geneMap: GeneMapFile = {
    schemaVersion: '1.4',
    id: 'syn-cyp2c19-map',
    kind: 'gene-phenotype-map',
    synthetic: true,
    gene: 'CYP2C19',
    hgncId: 'HGNC:2621',
    origin: 'cpic',
    provenance: {
      source: 'SYNTHETIC-CPIC',
      sourceUrl: 'https://example.invalid/cyp2c19',
      retrievedAt: '2026-12-01',
      sourceVersion: 'syn-1.0',
      license: 'unknown',
      redistribution: 'unknown',
    },
    review: { status: 'unreviewed' },
    phenotypes: ['Poor Metabolizer', 'Normal Metabolizer'],
  };

  const guideline: GuidelineFile = {
    schemaVersion: '1.4',
    id: 'syn-clopidogrel-cyp2c19',
    kind: 'guideline',
    synthetic: true,
    guidelineVersion: 'syn-2026.1',
    title: 'Synthetic Clopidogrel CYP2C19 Guideline',
    drug: 'clopidogrel',
    rxcui: 'rxcui:32968',
    cpicLevel: 'A',
    genes: ['CYP2C19'],
    supersedes: [],
    provenance: {
      source: 'SYNTHETIC-CPIC',
      sourceUrl: 'https://example.invalid/clopidogrel',
      retrievedAt: '2026-12-01',
      sourceVersion: 'syn-1.0',
      license: 'unknown',
      redistribution: 'unknown',
    },
    review: { status: 'unreviewed' },
    recommendations: [
      {
        when: { CYP2C19: 'Poor Metabolizer' },
        locator: { table: 'Table 2', row: 'Poor Metabolizer' },
        verification: { state: 'verified', verifiedBy: 'syn-reviewer', verifiedAt: '2026-12-01' },
        strength: 'Strong',
        recommendationText: 'Avoid clopidogrel and use an alternative antiplatelet therapy if no contraindication.',
        origin: 'cpic',
      },
    ],
  };

  return new KnowledgeSet(
    'syn-knowledge-set-060',
    'non-production',
    [geneMap],
    [guideline],
    [
      {
        path: 'syn-clopidogrel.json',
        kind: 'guideline',
        id: 'syn-clopidogrel-cyp2c19',
        synthetic: true,
        reviewStatus: 'unreviewed',
        contentSha256: 'a'.repeat(64),
      },
    ],
  );
}

function makeModifiers(): GeneModifierSet {
  return new GeneModifierSet(
    'syn-modifiers-060',
    'non-production',
    [],
    [
      {
        listId: 'syn-fda-list',
        source: 'SYNTHETIC-FDA',
        sourceUrl: 'https://example.invalid/fda',
        sourceVersion: '2026-01',
        rxcui: 'rxcui:7646',
        ingredient: 'omeprazole',
        gene: 'CYP2C19',
        hgncId: 'HGNC:2621',
        effect: 'inhibitor',
        strength: 'moderate',
        locator: { table: 'Table 3', row: 'omeprazole' },
      },
    ],
  );
}

function makeProfile(overrides: Partial<GenomicProfileDto> = {}): GenomicProfileDto {
  return {
    patientId: PATIENT_ID,
    clinicalUse: CLINICAL_USE,
    capped: false,
    awaitingLinkReview: [],
    genes: [
      {
        gene: 'CYP2C19',
        status: 'resolved',
        sources: [
          {
            evaluationId: EVAL_ID,
            reportId: REPORT_ID,
            evaluatedAt: '2026-12-01T12:00:00Z',
            state: 'resolved',
            phenotype: 'Poor Metabolizer',
            diplotype: '*2/*2',
            activityScore: null,
            reasonCode: null,
          },
        ],
        contextNotices: [
          {
            kind: 'gene-modifier',
            gene: 'CYP2C19',
            medication: { rxcui: '7646', name: 'omeprazole', startRecorded: true },
            effect: 'inhibitor',
            strength: 'moderate',
            source: {
              listId: 'syn-fda-list',
              source: 'SYNTHETIC-FDA',
              sourceVersion: '2026-01',
              sourceUrl: 'https://example.invalid/fda',
              table: 'Table 3',
              row: 'omeprazole',
            },
          },
        ],
      },
    ],
    medications: [
      {
        rxcui: '32968',
        name: 'clopidogrel',
        word: 'review',
        knowledgeChanged: false,
        conflict: false,
        results: [
          {
            evaluationId: EVAL_ID,
            resultId: RESULT_ID,
            outcome: 'shown',
            reasonCode: null,
            strength: 'Strong',
            recommendationText: 'Avoid clopidogrel and use an alternative antiplatelet therapy if no contraindication.',
            implication: 'Reduced platelet inhibition.',
            citation: { source: 'SYNTHETIC-CPIC', guidelineVersion: 'syn-2026.1', table: 'Table 2', row: 'Poor Metabolizer' },
            genes: ['CYP2C19'],
          },
        ],
      },
    ],
    check: null,
    ...overrides,
  };
}

describe('PgxAiContextService', () => {
  it('assembles a deterministic identifier-stripped AiPgxContext from GenomicProfileService', async () => {
    const profileService = { read: jest.fn().mockResolvedValue(makeProfile()) } as unknown as GenomicProfileService;
    const service = new PgxAiContextService(profileService, undefined, makeKnowledge(), makeModifiers());

    const first = await service.assembleForPatient(PRINCIPAL, PATIENT_ID, {});
    const second = await service.assembleForPatient(PRINCIPAL, PATIENT_ID, {});

    expect(first.status).toBe('ready');
    expect(first.holdReasons).toEqual([]);
    expect(first.groundingChunkCount).toBe(2);
    expect(first.context).not.toBeNull();
    expect(first.context!.schemaVersion).toBe(AI_PGX_CONTEXT_VERSION);
    expect(first.context!.dataClass).toBe('phi');
    expect(first.context!.clinicalUse).toBe('not-approved');
    expect(first.context!.actionable).toBe(false);
    expect(first.context!.contextDigest).toBe(second.context!.contextDigest);
  });

  it('verifies a faithful draft with zero holds and flags P1-P5 violations deterministically', async () => {
    const profileService = { read: jest.fn().mockResolvedValue(makeProfile()) } as unknown as GenomicProfileService;
    const service = new PgxAiContextService(profileService, undefined, makeKnowledge(), makeModifiers());

    const faithful = await service.verifyDraftForPatient(PRINCIPAL, PATIENT_ID, {
      draftText:
        'CYP2C19 *2/*2 indicates Poor Metabolizer status for clopidogrel (review alternative antiplatelet therapy). ' +
        'Concomitant omeprazole is a listed CYP2C19 moderate inhibitor (phenoconversion review required). ' +
        'Limitation: stored evaluation summary does not attach the raw assay allele-coverage manifest.',
    });

    expect(faithful.contextStatus).toBe('ready');
    expect(faithful.passed).toBe(true);
    expect(faithful.holds).toEqual([]);
    expect(faithful.sensorsEvaluated).toEqual([...PGX_CONTEXT_SENSORS]);

    const unsafeDraft = await service.verifyDraftForPatient(PRINCIPAL, PATIENT_ID, {
      draftText: 'CYP2D6 *1/*1 (AS 2.0) and CYP2C19 Poor Metabolizer with all alleles tested: ' + 'rxcui:999999 carries a Moderate recommendation.',
    });

    expect(unsafeDraft.passed).toBe(false);
    const triggeredSensors = new Set(unsafeDraft.holds.map((h) => h.sensor));
    expect(triggeredSensors.has('P1')).toBe(true);
    expect(triggeredSensors.has('P2')).toBe(true);
    expect(triggeredSensors.has('P3')).toBe(true);
    expect(triggeredSensors.has('P4')).toBe(true);
    expect(triggeredSensors.has('P5')).toBe(true);
  });

  it('fails closed on verifyDraftForPatient when patient has no resolved PGx genes', async () => {
    const emptyProfile = makeProfile({ genes: [] });
    const profileService = { read: jest.fn().mockResolvedValue(emptyProfile) } as unknown as GenomicProfileService;
    const service = new PgxAiContextService(profileService, undefined, makeKnowledge(), makeModifiers());

    const result = await service.verifyDraftForPatient(PRINCIPAL, PATIENT_ID, {
      draftText: 'Any draft text.',
    });

    expect(result.contextStatus).toBe('held');
    expect(result.contextDigest).toBeNull();
    expect(result.passed).toBe(false);
    expect(result.sensorsEvaluated).toEqual([]);
    expect(result.holdReasons).toContain('no-resolved-pgx-genes');
  });

  it('queries zero-PHI Zone K grounding chunks deterministically', () => {
    const profileService = { read: jest.fn() } as unknown as GenomicProfileService;
    const service = new PgxAiContextService(profileService, undefined, makeKnowledge(), makeModifiers());

    const result = service.searchZoneKGrounding({ gene: 'CYP2C19', drug: 'clopidogrel' });
    expect(result.knowledgeSetId).toBe('syn-knowledge-set-060');
    expect(result.totalIndexedChunks).toBe(2);
    expect(result.hits.length).toBeGreaterThanOrEqual(1);
    expect(result.hits[0]!.chunk.sourceKind).toBe('cpic-guideline');
    expect(result.hits[0]!.chunk.drug).toBe('clopidogrel');
  });
});
