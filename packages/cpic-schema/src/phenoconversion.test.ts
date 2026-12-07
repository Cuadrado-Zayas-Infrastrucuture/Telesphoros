import { describe, expect, it } from 'vitest';
import { computeEffectivePhenotype, phenoconversionModifierRuleSchema, type ActivityScorePhenotypeRange, type PhenoconversionModifierRule } from './phenoconversion';

const CYP2D6_RANGES: readonly ActivityScorePhenotypeRange[] = [
  { min: 0, max: 0, phenotype: 'Poor Metabolizer' },
  { min: 0.25, max: 1.0, phenotype: 'Intermediate Metabolizer' },
  { min: 1.25, max: 2.25, phenotype: 'Normal Metabolizer' },
  { min: 2.5, max: 10.0, phenotype: 'Ultrarapid Metabolizer' },
];

const BUPROPION_RULE: PhenoconversionModifierRule = phenoconversionModifierRuleSchema.parse({
  rxcui: '42347',
  atcCode: 'N06AX12',
  ingredient: 'bupropion',
  targetGene: 'CYP2D6',
  effect: 'inhibitor',
  strength: 'strong',
  activityScoreMultiplier: 0.0,
  discreteShiftMap: null,
  washoutWindowDays: 5,
  evidenceCitation: 'FDA Clinical DDI Table / Cicali et al. 2021',
  verificationState: 'verified',
});

const DULOXETINE_RULE: PhenoconversionModifierRule = phenoconversionModifierRuleSchema.parse({
  rxcui: '72625',
  atcCode: 'N06AX21',
  ingredient: 'duloxetine',
  targetGene: 'CYP2D6',
  effect: 'inhibitor',
  strength: 'moderate',
  activityScoreMultiplier: 0.5,
  discreteShiftMap: null,
  washoutWindowDays: 3,
  evidenceCitation: 'FDA Clinical DDI Table / Cicali et al. 2021',
  verificationState: 'verified',
});

const FLUOXETINE_RULE: PhenoconversionModifierRule = phenoconversionModifierRuleSchema.parse({
  rxcui: '4493',
  atcCode: 'N06AB03',
  ingredient: 'fluoxetine',
  targetGene: 'CYP2D6',
  effect: 'inhibitor',
  strength: 'strong',
  activityScoreMultiplier: 0.0,
  discreteShiftMap: null,
  washoutWindowDays: 35,
  evidenceCitation: 'FDA Clinical DDI Table (norfluoxetine long half-life)',
  verificationState: 'verified',
});

const OMEPRAZOLE_RULE: PhenoconversionModifierRule = phenoconversionModifierRuleSchema.parse({
  rxcui: '7646',
  atcCode: 'A02BC01',
  ingredient: 'omeprazole',
  targetGene: 'CYP2C19',
  effect: 'inhibitor',
  strength: 'strong',
  activityScoreMultiplier: null,
  discreteShiftMap: {
    'Normal Metabolizer': 'Poor Metabolizer',
    'Intermediate Metabolizer': 'Poor Metabolizer',
    'Rapid Metabolizer': 'Intermediate Metabolizer',
  },
  washoutWindowDays: 3,
  evidenceCitation: 'FDA Clinical DDI Table',
  verificationState: 'verified',
});

const RIFAMPIN_RULE: PhenoconversionModifierRule = phenoconversionModifierRuleSchema.parse({
  rxcui: '9384',
  atcCode: 'J04AB02',
  ingredient: 'rifampin',
  targetGene: 'CYP2C19',
  effect: 'inducer',
  strength: 'strong',
  activityScoreMultiplier: null,
  discreteShiftMap: { 'Normal Metabolizer': 'Ultrarapid Metabolizer' },
  washoutWindowDays: 14,
  evidenceCitation: 'FDA Clinical DDI Table',
  verificationState: 'verified',
});

describe('Step-2 deterministic phenoconversion shifting engine (dormant)', () => {
  it('shifts CYP2D6 Normal Metabolizer (AS 2.0) to Functional Poor Metabolizer (AS 0.0) with strong inhibitor bupropion', () => {
    const res = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: 2.0,
      medications: [{ rxcui: '42347', status: 'active' }],
      modifierRules: [BUPROPION_RULE],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });

    expect(res.status).toBe('shifted');
    expect(res.baselinePhenotype).toBe('Normal Metabolizer');
    expect(res.effectivePhenotype).toBe('Poor Metabolizer');
    expect(res.baselineActivityScore).toBe(2.0);
    expect(res.effectiveActivityScore).toBe(0);
    expect(res.uncertaintyFlag).toBeNull();
    expect(res.appliedModifiers).toHaveLength(1);
  });

  it('shifts CYP2D6 Normal Metabolizer (AS 2.0) to Functional Intermediate Metabolizer (AS 1.0) with moderate inhibitor duloxetine', () => {
    const res = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: 2.0,
      medications: [{ rxcui: '72625', status: 'active' }],
      modifierRules: [DULOXETINE_RULE],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });

    expect(res.status).toBe('shifted');
    expect(res.effectivePhenotype).toBe('Intermediate Metabolizer');
    expect(res.effectiveActivityScore).toBe(1.0);
  });

  it('applies non-stacking worst-case inhibitor precedence when multiple inhibitors are active', () => {
    const res = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: 2.0,
      medications: [
        { rxcui: '72625', status: 'active' },
        { rxcui: '42347', status: 'active' },
      ],
      modifierRules: [DULOXETINE_RULE, BUPROPION_RULE],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });

    expect(res.effectiveActivityScore).toBe(0);
    expect(res.effectivePhenotype).toBe('Poor Metabolizer');
    expect(res.appliedModifiers).toHaveLength(2);
  });

  it('enforces fluoxetine 35-day washout window after discontinuation and clears after day 35', () => {
    const withinWashout = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: 2.0,
      medications: [{ rxcui: '4493', status: 'stopped', stoppedAt: '2026-11-23' }],
      modifierRules: [FLUOXETINE_RULE],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });
    expect(withinWashout.status).toBe('shifted');
    expect(withinWashout.effectivePhenotype).toBe('Poor Metabolizer');
    expect(withinWashout.appliedModifiers[0]?.residualWashoutUntil).toBe('2026-12-28');

    const cleared = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: 2.0,
      medications: [{ rxcui: '4493', status: 'stopped', stoppedAt: '2026-10-20' }],
      modifierRules: [FLUOXETINE_RULE],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });
    expect(cleared.status).toBe('unchanged');
    expect(cleared.effectivePhenotype).toBe('Normal Metabolizer');
    expect(cleared.appliedModifiers).toHaveLength(0);
  });

  it('fails closed with held-conflict when simultaneous inhibitor and inducer target the same gene', () => {
    const res = computeEffectivePhenotype({
      gene: 'CYP2C19',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: null,
      medications: [
        { rxcui: '7646', status: 'active' },
        { rxcui: '9384', status: 'active' },
      ],
      modifierRules: [OMEPRAZOLE_RULE, RIFAMPIN_RULE],
      asOfDate: '2026-12-07',
    });

    expect(res.status).toBe('held-conflict');
    expect(res.effectivePhenotype).toBeNull();
    expect(res.appliedModifiers).toHaveLength(2);
  });

  it('ignores disputed modifier rules', () => {
    const disputed: PhenoconversionModifierRule = { ...BUPROPION_RULE, verificationState: 'disputed' };
    const res = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: 2.0,
      medications: [{ rxcui: '42347', status: 'active' }],
      modifierRules: [disputed],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });
    expect(res.status).toBe('unchanged');
    expect(res.appliedModifiers).toHaveLength(0);
  });

  it('flags high-copy-saturation for CYP2D6 UM (AS >= 3.0) with strong inhibitor', () => {
    const res = computeEffectivePhenotype({
      gene: 'CYP2D6',
      baselinePhenotype: 'Ultrarapid Metabolizer',
      baselineActivityScore: 3.0,
      medications: [{ rxcui: '42347', status: 'active' }],
      modifierRules: [BUPROPION_RULE],
      activityScoreRanges: CYP2D6_RANGES,
      asOfDate: '2026-12-07',
    });
    expect(res.status).toBe('shifted');
    expect(res.uncertaintyFlag).toBe('high-copy-saturation');
  });

  it('applies discrete shift map for non-AS gene CYP2C19 with omeprazole', () => {
    const res = computeEffectivePhenotype({
      gene: 'CYP2C19',
      baselinePhenotype: 'Normal Metabolizer',
      baselineActivityScore: null,
      medications: [{ rxcui: '7646', status: 'active' }],
      modifierRules: [OMEPRAZOLE_RULE],
      asOfDate: '2026-12-07',
    });
    expect(res.status).toBe('shifted');
    expect(res.baselinePhenotype).toBe('Normal Metabolizer');
    expect(res.effectivePhenotype).toBe('Poor Metabolizer');
  });
});
