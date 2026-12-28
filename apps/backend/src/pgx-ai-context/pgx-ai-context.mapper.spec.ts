import { CLINICAL_USE, type GenomicProfileDto } from '@telesphoros/shared-types';
import type { GeneMapFile, GuidelineFile } from '@telesphoros/cpic-schema';
import { GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import { KnowledgeSet } from '../services/knowledge/knowledge-set';
import { buildZoneKGroundingChunks, mapDraftResult, mapGenomicProfileToAiPgxInput } from './pgx-ai-context.mapper';

const PATIENT_ID = '11111111-1111-4111-8111-111111111111';
const EVAL_ID = '22222222-2222-4222-8222-222222222222';
const REPORT_ID = '33333333-3333-4333-8333-333333333333';
const RESULT_ID = '44444444-4444-4444-8444-444444444444';

function makeSyntheticKnowledge(): KnowledgeSet {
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
    phenotypes: ['Poor Metabolizer', 'Intermediate Metabolizer', 'Normal Metabolizer'],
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
        implication: 'Significantly reduced platelet inhibition and increased risk for adverse cardiovascular events.',
        origin: 'cpic',
      },
      {
        when: { CYP2C19: 'Intermediate Metabolizer' },
        locator: { table: 'Table 2', row: 'Intermediate Metabolizer' },
        verification: { state: 'unverified' },
        strength: 'Moderate',
        recommendationText: 'UNVERIFIED TEXT THAT MUST NEVER BE INDEXED.',
        origin: 'cpic',
      },
      {
        when: { CYP2C19: 'Normal Metabolizer' },
        locator: { table: 'Table 2', row: 'Normal Metabolizer' },
        verification: { state: 'disputed', note: 'Disputed in synthetic test.' },
        strength: 'Strong',
        recommendationText: 'DISPUTED TEXT THAT MUST NEVER BE INDEXED.',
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

function makeSyntheticModifiers(): GeneModifierSet {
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

function makeSyntheticProfile(overrides: Partial<GenomicProfileDto> = {}): GenomicProfileDto {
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
      {
        rxcui: '7646',
        name: 'omeprazole',
        word: 'no-guideline-loaded',
        knowledgeChanged: false,
        conflict: false,
        results: [],
      },
    ],
    check: null,
    ...overrides,
  };
}

describe('pgx-ai-context.mapper', () => {
  it('maps a resolved genomic profile with phenoconversion notices and drug assessments into AiPgxContextInput', () => {
    const result = mapGenomicProfileToAiPgxInput(makeSyntheticProfile(), makeSyntheticKnowledge(), {
      now: '2026-12-02T10:00:00.000Z',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.input.ageBand).toBe('unknown');
    expect(result.input.synthetic).toBe(true);
    expect(result.input.knowledgeSetId).toBe('syn-knowledge-set-060');
    expect(result.input.geneFindings).toHaveLength(1);
    expect(result.input.geneFindings[0]).toMatchObject({
      gene: 'CYP2C19',
      hgncId: 'HGNC:2621',
      reportedDiplotype: '*2/*2',
      genotypePhenotype: 'Poor Metabolizer',
      effectivePhenotype: 'Poor Metabolizer (phenoconversion review)',
    });
    expect(result.input.geneFindings[0]!.phenoconversionNotices).toHaveLength(1);
    expect(result.input.geneFindings[0]!.phenoconversionNotices[0]).toMatchObject({
      modifierDrug: 'omeprazole',
      modifierRxcui: 'rxcui:7646',
      effect: 'moderate-inhibitor',
    });
    expect(result.input.activeMedications).toEqual([
      { drug: 'clopidogrel', rxcui: 'rxcui:32968', modifierRoles: [] },
      { drug: 'omeprazole', rxcui: 'rxcui:7646', modifierRoles: ['CYP2C19 moderate inhibitor'] },
    ]);
    expect(result.input.deterministicDrugAssessments).toHaveLength(1);
    expect(result.input.deterministicDrugAssessments[0]).toMatchObject({
      drug: 'clopidogrel',
      rxcui: 'rxcui:32968',
      outcome: 'shown',
      cpicLevel: 'A',
      strength: 'Strong',
    });
  });

  it('fails closed when no knowledge set is loaded', () => {
    const result = mapGenomicProfileToAiPgxInput(makeSyntheticProfile(), undefined);
    expect(result).toEqual({ ok: false, input: null, holdReasons: ['no-knowledge-set-loaded'] });
  });

  it('fails closed when a gene has an unresolved conflict across evaluations', () => {
    const profile = makeSyntheticProfile({
      genes: [
        {
          gene: 'CYP2C19',
          status: 'conflict',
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
        },
      ],
    });
    const result = mapGenomicProfileToAiPgxInput(profile, makeSyntheticKnowledge());
    expect(result.ok).toBe(false);
    expect(result.holdReasons).toContain('gene-conflict:CYP2C19');
    expect(result.holdReasons).toContain('no-resolved-pgx-genes');
  });

  it('indexes only verified guideline rows and listed modifiers into zero-PHI Zone K grounding chunks', () => {
    const chunks = buildZoneKGroundingChunks(makeSyntheticKnowledge(), makeSyntheticModifiers());
    expect(chunks).toHaveLength(2);
    expect(chunks.map((c) => c.sourceKind)).toEqual(['cpic-guideline', 'fda-modifier-table']);
    expect(chunks[0]!.text).toContain('Avoid clopidogrel');
    expect(chunks.some((c) => c.text.includes('UNVERIFIED'))).toBe(false);
    expect(chunks.some((c) => c.text.includes('DISPUTED'))).toBe(false);
  });

  it('reads table, row and column from the stored nested citation.locator shape in mapDraftResult and context projection', () => {
    const base = makeSyntheticProfile();
    const profile = makeSyntheticProfile({
      medications: [
        {
          ...base.medications[0]!,
          results: [
            {
              ...base.medications[0]!.results[0]!,
              citation: {
                guidelineId: 'syn-cpic-clopidogrel',
                guidelineVersion: 'syn-2026.1',
                sourceUrl: 'https://synthetic.example/clopidogrel',
                locator: { table: 'Table 2', row: 'Poor Metabolizer', column: 'Adults' },
                verification: 'verified',
              },
            },
          ],
        },
        base.medications[1]!,
      ],
    });
    const knowledge = makeSyntheticKnowledge();
    const draft = mapDraftResult(profile, knowledge, '32968');
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      expect(draft.result.locator).toEqual({ table: 'Table 2', row: 'Poor Metabolizer', column: 'Adults' });
    }
    const projected = mapGenomicProfileToAiPgxInput(profile, knowledge, { now: '2026-12-02T10:00:00.000Z' });
    expect(projected.ok).toBe(true);
    if (projected.ok) {
      expect(projected.input.deterministicDrugAssessments[0]!.citationLocator).toContain('Table 2');
      expect(projected.input.deterministicDrugAssessments[0]!.citationLocator).toContain('Poor Metabolizer');
      expect(projected.input.deterministicDrugAssessments[0]!.citationLocator).toContain('Adults');
    }
  });
});
