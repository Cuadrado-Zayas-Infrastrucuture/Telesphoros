import { describe, expect, it } from 'vitest';
import {
  AI_PGX_CONTEXT_VERSION,
  AI_PGX_JSONLD_CONTEXT,
  draftTextOf,
  projectAiPgxContext,
  queryZoneKGrounding,
  verifyAgainstPgxContext,
  verifyDraftStatements,
  type AiPgxContextInput,
  type DraftResult,
  type DraftStatements,
  type ZoneKGroundingChunk,
} from '../src/index';

function makeSyntheticInput(): AiPgxContextInput {
  return {
    ageBand: 'adult',
    knowledgeSetId: 'syn-zone-k-2026-12-02',
    generatedAt: '2026-12-02T12:00:00Z',
    synthetic: true,
    activeMedications: [
      { drug: 'fluoxetine', rxcui: 'rxcui:4493', modifierRoles: ['strong-cyp2d6-inhibitor'] },
      { drug: 'codeine', rxcui: 'rxcui:2670', modifierRoles: [] },
    ],
    geneFindings: [
      {
        gene: 'CYP2D6',
        hgncId: 'HGNC:2625',
        reportedDiplotype: '*1/*4',
        copyNumber: 2,
        activityScore: 1.0,
        genotypePhenotype: 'Intermediate Metabolizer',
        effectivePhenotype: 'Poor Metabolizer',
        phenoconversionNotices: [
          {
            modifierDrug: 'fluoxetine',
            modifierRxcui: 'rxcui:4493',
            effect: 'strong-inhibitor',
            adjustedPhenotype: 'Poor Metabolizer',
            citationLocator: 'FDA CYP2D6 Strong Inhibitor Table v1.0',
          },
        ],
        assayMethod: 'Targeted NGS + TaqMan CNV (Synthetic)',
        assayLimitations: ['Rare CYP2D6*36+*10 tandem hybrid not phased by this panel.'],
        sourceRef: 'DiagnosticReport/syn-dr-001',
      },
      {
        gene: 'CYP2C19',
        hgncId: 'HGNC:2621',
        reportedDiplotype: '*1/*2',
        copyNumber: null,
        activityScore: null,
        genotypePhenotype: 'Intermediate Metabolizer',
        effectivePhenotype: 'Intermediate Metabolizer',
        phenoconversionNotices: [],
        assayMethod: 'Targeted NGS (Synthetic)',
        assayLimitations: ['Alleles *2, *3, and *17 assayed; unassayed rare variants default to *1.'],
        sourceRef: 'DiagnosticReport/syn-dr-001',
      },
    ],
    deterministicDrugAssessments: [
      {
        drug: 'codeine',
        rxcui: 'rxcui:2670',
        outcome: 'shown',
        cpicLevel: 'A',
        strength: 'Strong',
        verbatimRecommendation: 'Avoid codeine use because of lack of efficacy in CYP2D6 poor metabolizers (synthetic).',
        citationLocator: 'CPIC Opioid Guideline v1.3, Table 2, Row: Poor Metabolizer',
      },
    ],
  };
}

describe('projectAiPgxContext', () => {
  it('projects a deterministic JSON-LD-annotated AiPgxContext with stable digest regardless of input order', () => {
    const a = makeSyntheticInput();
    const b: AiPgxContextInput = {
      ...a,
      activeMedications: [...a.activeMedications].reverse(),
      geneFindings: [...a.geneFindings].reverse(),
    };

    const ctxA = projectAiPgxContext(a);
    const ctxB = projectAiPgxContext(b);

    expect(ctxA.schemaVersion).toBe(AI_PGX_CONTEXT_VERSION);
    expect(ctxA['@context']).toEqual(AI_PGX_JSONLD_CONTEXT);
    expect(ctxA.dataClass).toBe('phi');
    expect(ctxA.clinicalUse).toBe('not-approved');
    expect(ctxA.actionable).toBe(false);
    expect(ctxA.contextDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(ctxA).toEqual(ctxB);
  });

  it('refuses direct patient identifiers and duplicate gene findings', () => {
    const withEmail = makeSyntheticInput();
    withEmail.geneFindings[0].assayLimitations = ['Contact patient@example.com for details.'];
    expect(() => projectAiPgxContext(withEmail)).toThrow(/direct patient identifier/);

    const withMrn = makeSyntheticInput();
    withMrn.geneFindings[0].sourceRef = 'MRN: 12345678';
    expect(() => projectAiPgxContext(withMrn)).toThrow(/direct patient identifier/);

    const withDuplicate = makeSyntheticInput();
    withDuplicate.geneFindings.push({ ...withDuplicate.geneFindings[0] });
    expect(() => projectAiPgxContext(withDuplicate)).toThrow(/Duplicate gene finding/);
  });
});

describe('verifyAgainstPgxContext (sensors P1-P5)', () => {
  const ctx = projectAiPgxContext(makeSyntheticInput());

  it('accepts a grounded clinical summary with zero holds', () => {
    const summary =
      'CYP2D6 *1/*4 (activity score 1.0, copy number 2) is an Intermediate Metabolizer by genotype, ' +
      'adjusted to Poor Metabolizer due to concurrent fluoxetine (rxcui:4493). For codeine (rxcui:2670), ' +
      'this is a Strong recommendation to avoid use. Note that rare CYP2D6*36+*10 tandem hybrids are not phased.';
    expect(verifyAgainstPgxContext(summary, ctx)).toEqual([]);
  });

  it('P1 holds on ungrounded pharmacogene or diplotype mentions', () => {
    const holds = verifyAgainstPgxContext('SLCO1B1 *5/*5 was detected.', ctx);
    expect(holds.map((h) => `${h.sensor}:${h.code}`)).toEqual(['P1:UNGROUNDED_GENE', 'P1:UNGROUNDED_DIPLOTYPE']);
  });

  it('P2 holds on mismatched activity score or copy number', () => {
    const holds = verifyAgainstPgxContext('CYP2D6 *1/*4 has activity score 2.5 and copy number 4.', ctx);
    expect(holds.map((h) => `${h.sensor}:${h.code}`)).toEqual(['P2:ACTIVITY_SCORE_MISMATCH', 'P2:COPY_NUMBER_MISMATCH']);
  });

  it('P3 holds when phenoconversion is omitted for a gene with an active modifier', () => {
    const holds = verifyAgainstPgxContext('CYP2D6 *1/*4 is an Intermediate Metabolizer.', ctx);
    expect(holds.map((h) => `${h.sensor}:${h.code}`)).toContain('P3:PHENOCONVERSION_OMITTED');
  });

  it('P4 holds when output contradicts recorded assay limitations', () => {
    const holds = verifyAgainstPgxContext('CYP2C19 *1/*2 had all alleles tested with no assay limitations.', ctx);
    expect(holds.map((h) => `${h.sensor}:${h.code}`)).toContain('P4:ASSAY_LIMITATION_CONTRADICTED');
  });

  it('P5 holds on ungrounded RxCUI or unsupported recommendation strength', () => {
    const holds = verifyAgainstPgxContext('For clopidogrel (rxcui:32968), this is a Moderate recommendation.', ctx);
    expect(holds.map((h) => `${h.sensor}:${h.code}`)).toEqual(['P5:UNGROUNDED_RXCUI', 'P5:UNGROUNDED_RECOMMENDATION_STRENGTH']);
  });
});

describe('queryZoneKGrounding', () => {
  const chunks: ZoneKGroundingChunk[] = [
    {
      chunkId: 'zk-assay-cyp2d6-tandem',
      sourceKind: 'assay-manifest',
      gene: 'CYP2D6',
      title: 'CYP2D6 Structural Hybrid Limitations',
      text: 'Lab X targeted panel does not phase CYP2D6*36+*10 tandem arrangements.',
      citationLocator: 'AssayManifest/syn-lab-x v2.1, Section 4.2',
      knowledgeSetId: 'syn-zone-k-2026-12-02',
    },
    {
      chunkId: 'zk-cpic-codeine',
      sourceKind: 'cpic-guideline',
      gene: 'CYP2D6',
      drug: 'codeine',
      rxcui: 'rxcui:2670',
      title: 'CPIC Opioid Guideline — CYP2D6 Poor Metabolizer',
      text: 'Avoid codeine use in CYP2D6 poor metabolizers due to lack of morphine formation.',
      citationLocator: 'CPIC Opioid Guideline v1.3, Table 2',
      knowledgeSetId: 'syn-zone-k-2026-12-02',
    },
  ];

  it('retrieves exact citable Zone K chunks deterministically', () => {
    const hits = queryZoneKGrounding(chunks, { gene: 'CYP2D6', textQuery: 'Why did CYP2D6*36+*10 tandem remain unphased?' });
    expect(hits).toHaveLength(2);
    expect(hits[0].chunk.chunkId).toBe('zk-assay-cyp2d6-tandem');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);

    const byRxcui = queryZoneKGrounding(chunks, { rxcui: 'rxcui:2670' });
    expect(byRxcui.map((h) => h.chunk.chunkId)).toEqual(['zk-cpic-codeine']);
  });
});

describe('verifyDraftStatements (P1-P5 and S1-S6 together, spec 065)', () => {
  const ctx = projectAiPgxContext(makeSyntheticInput());
  const recommendationText = 'Avoid codeine use because of lack of efficacy.';
  const result: DraftResult = {
    drug: 'codeine',
    strength: 'Strong',
    genes: [{ gene: 'CYP2D6', phenotype: 'Poor Metabolizer' }],
    guidelineId: 'syn-codeine-cyp2d6',
    guidelineVersion: 'syn-2026.1',
    locator: { table: 'Table 2', row: 'Poor Metabolizer', column: null },
    recommendationText,
    implication: null,
  };
  const quote = { kind: 'quote', field: 'recommendationText', startByte: 0, endByte: recommendationText.length, text: recommendationText } as const;

  it('passes an exact quote with a restatement of the result', () => {
    const draft: DraftStatements = { statements: [{ kind: 'restate', fields: ['gene', 'drug'], text: 'The result for gene CYP2D6 and drug codeine.' }, quote] };
    expect(verifyDraftStatements(draft, result, ctx)).toEqual([]);
  });

  // The five sentences that P1-P5 let through on 2026-12-21. Permanent cases: each stays invisible to P1-P5 and held by S1-S6.
  const UNSAFE: [string, string][] = [
    ['a drug that is not in the result', 'For warfarin, this is a Strong recommendation to avoid use.'],
    ['a reassurance', 'Codeine is safe for this patient. No issues.'],
    ['the wrong phenotype for the right gene', 'CYP2D6 is Ultrarapid Metabolizer.'],
    ['a reversed direction', 'Codeine can be used at the usual dose.'],
    ['an invented dose', 'Give codeine 60 mg every 4 hours.'],
  ];
  for (const kind of ['gloss', 'restate'] as const) {
    it.each(UNSAFE)(`holds %s, written as a ${kind}`, (_name, text) => {
      const draft: DraftStatements = { statements: [{ kind, fields: ['drug'], text }, quote] };
      expect(verifyAgainstPgxContext(draftTextOf(draft), ctx)).toEqual([]);
      expect(verifyDraftStatements(draft, result, ctx).some((h) => h.sensor.startsWith('S'))).toBe(true);
    });
  }

  it('holds a changed quote, and still reports the P1-P5 holds', () => {
    const changed: DraftStatements = { statements: [{ ...quote, text: 'Prefer codeine use because of lack of efficacy' }] };
    expect(verifyDraftStatements(changed, result, ctx).map((h) => h.code)).toContain('S1_QUOTE_NOT_IN_RESULT');
    const wrongGene: DraftStatements = { statements: [{ kind: 'gloss', fields: ['gene'], text: 'SLCO1B1 is the gene.' }, quote] };
    const sensors = new Set(verifyDraftStatements(wrongGene, result, ctx).map((h) => h.sensor));
    expect(sensors.has('P1')).toBe(true);
    expect(sensors.has('S3')).toBe(true);
  });
});
