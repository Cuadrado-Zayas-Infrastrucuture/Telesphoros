import { describe, expect, it } from 'vitest';
import { resolveAmbiguousDiplotypes, type ActionEquivalenceKey, type SingleCandidateEvaluation } from './ambiguity-resolver';

const CLOP_PM_KEY: ActionEquivalenceKey = {
  outcome: 'shown',
  guidelineId: 'cpic-clopidogrel-cyp2c19',
  guidelineVersion: '2022.1',
  cpicStrength: 'Strong',
  canonicalActionCode: 'AVOID_USE_ALTERNATIVE',
  cellSha256: 'a'.repeat(64),
};

const CODEINE_NM_KEY: ActionEquivalenceKey = {
  outcome: 'shown',
  guidelineId: 'cpic-opioids-cyp2d6',
  guidelineVersion: '2021.1',
  cpicStrength: 'Strong',
  canonicalActionCode: 'USE_LABEL_DOSING',
  cellSha256: 'b'.repeat(64),
};

const CODEINE_IM_KEY: ActionEquivalenceKey = {
  outcome: 'shown',
  guidelineId: 'cpic-opioids-cyp2d6',
  guidelineVersion: '2021.1',
  cpicStrength: 'Moderate',
  canonicalActionCode: 'USE_LABEL_DOSING_MONITOR',
  cellSha256: 'c'.repeat(64),
};

describe('resolveAmbiguousDiplotypes (Ambiguity-to-Action Resolver)', () => {
  it('suppresses noise when all candidates map to the exact same verified prescribing action (clopidogrel CYP2C19 *2/*2 vs *2/*3)', () => {
    const res = resolveAmbiguousDiplotypes(['*2/*2', '*2/*3'], (diplotype): SingleCandidateEvaluation => ({
      diplotype,
      effectivePhenotype: 'Poor Metabolizer',
      outcome: 'shown',
      verificationState: 'verified',
      reasonCode: null,
      actionKey: CLOP_PM_KEY,
      recommendationText: 'Avoid clopidogrel if possible; consider prasugrel or ticagrelor.',
    }));

    expect(res.resolution).toBe('resolved-by-action-equivalence');
    expect(res.outcome).toBe('shown');
    expect(res.suppressedNoise).toBe(true);
    expect(res.candidateCount).toBe(2);
    expect(res.candidatesEvaluated).toHaveLength(2);
  });

  it('holds with held-divergent-action when candidates map to conflicting CPIC prescribing actions (codeine *1x2/*4 vs *1/*4x2)', () => {
    const res = resolveAmbiguousDiplotypes(['*1x2/*4', '*1/*4x2'], (diplotype): SingleCandidateEvaluation => {
      if (diplotype === '*1x2/*4') {
        return {
          diplotype,
          effectivePhenotype: 'Normal Metabolizer',
          outcome: 'shown',
          verificationState: 'verified',
          reasonCode: null,
          actionKey: CODEINE_NM_KEY,
          recommendationText: 'Use label recommended age- or weight-specific dosing.',
        };
      }
      return {
        diplotype,
        effectivePhenotype: 'Intermediate Metabolizer',
        outcome: 'shown',
        verificationState: 'verified',
        reasonCode: null,
        actionKey: CODEINE_IM_KEY,
        recommendationText: 'Use label recommended age- or weight-specific dosing; monitor for lack of efficacy.',
      };
    });

    expect(res.resolution).toBe('held-divergent-action');
    expect(res.outcome).toBe('held');
    expect(res.suppressedNoise).toBe(false);
    expect(res.candidatesEvaluated.map((c) => c.canonicalActionCode)).toEqual(['USE_LABEL_DOSING', 'USE_LABEL_DOSING_MONITOR']);
  });

  it('fails closed with held-candidate-blocked when ANY candidate hits a disputed or unverified cell', () => {
    const res = resolveAmbiguousDiplotypes(['*2/*2', '*2/*3'], (diplotype): SingleCandidateEvaluation => ({
      diplotype,
      effectivePhenotype: 'Poor Metabolizer',
      outcome: 'shown',
      verificationState: diplotype === '*2/*3' ? 'disputed' : 'verified',
      reasonCode: diplotype === '*2/*3' ? 'cell-disputed' : null,
      actionKey: CLOP_PM_KEY,
      recommendationText: null,
    }));

    expect(res.resolution).toBe('held-candidate-blocked');
    expect(res.outcome).toBe('held');
    if (res.resolution === 'held-candidate-blocked') {
      expect(res.blockingReasonCode).toBe('cell-disputed');
    }
    expect(res.suppressedNoise).toBe(false);
  });

  it('fails closed with held-invalid-candidates on empty or >20 candidate sets', () => {
    const empty = resolveAmbiguousDiplotypes([], () => {
      throw new Error('should not evaluate');
    });
    expect(empty.resolution).toBe('held-invalid-candidates');
    if (empty.resolution === 'held-invalid-candidates') {
      expect(empty.blockingReasonCode).toBe('malformed-diplotype');
    }

    const tooMany = Array.from({ length: 21 }, (_, i) => `*1/*${i + 1}`);
    const overflow = resolveAmbiguousDiplotypes(tooMany, () => {
      throw new Error('should not evaluate');
    });
    expect(overflow.resolution).toBe('held-invalid-candidates');
    if (overflow.resolution === 'held-invalid-candidates') {
      expect(overflow.blockingReasonCode).toBe('malformed-diplotype');
    }
  });
});
