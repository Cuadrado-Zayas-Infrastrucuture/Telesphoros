import { z } from 'zod';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const PHENOCONVERSION_TARGET_GENES = ['CYP2D6', 'CYP2C19', 'CYP2C9', 'CYP3A4', 'CYP3A5'] as const;
export const phenoconversionTargetGeneSchema = z.enum(PHENOCONVERSION_TARGET_GENES);
export type PhenoconversionTargetGene = z.infer<typeof phenoconversionTargetGeneSchema>;

export const phenoconversionModifierRuleSchema = z.strictObject({
  rxcui: z.string().regex(/^[1-9][0-9]{0,15}$/),
  atcCode: z.string().min(1).max(16),
  ingredient: z.string().min(1).max(120),
  targetGene: phenoconversionTargetGeneSchema,
  effect: z.enum(['inhibitor', 'inducer']),
  strength: z.enum(['strong', 'moderate']),
  /** Activity-score multiplier for AS-based genes (e.g., strong inhibitor = 0.0, moderate = 0.5). */
  activityScoreMultiplier: z.number().min(0).max(5).nullable(),
  /** Explicit phenotype shift table for non-AS genes (e.g., CYP2C19) or inducers. */
  discreteShiftMap: z.record(z.string(), z.string()).nullable(),
  /** Days post-discontinuation during which residual phenoconversion persists (e.g., fluoxetine = 35). */
  washoutWindowDays: z.number().int().min(0).max(90),
  evidenceCitation: z.string().min(1).max(240),
  verificationState: z.enum(['verified', 'disputed']),
});
export type PhenoconversionModifierRule = z.infer<typeof phenoconversionModifierRuleSchema>;

export const activeOrRecentMedicationSchema = z.strictObject({
  rxcui: z.string().regex(/^[1-9][0-9]{0,15}$/),
  status: z.enum(['active', 'stopped']),
  stoppedAt: z.string().regex(ISO_DATE).optional(),
});
export type ActiveOrRecentMedication = z.infer<typeof activeOrRecentMedicationSchema>;

export interface ActivityScorePhenotypeRange {
  readonly min: number;
  readonly max: number;
  readonly phenotype: string;
}

export interface AppliedPhenoconversionModifier {
  readonly rxcui: string;
  readonly ingredient: string;
  readonly effect: 'inhibitor' | 'inducer';
  readonly strength: 'strong' | 'moderate';
  readonly evidenceCitation: string;
  readonly residualWashoutUntil: string | null;
}

export interface PhenoconversionShiftResult {
  readonly status: 'unchanged' | 'shifted' | 'held-conflict' | 'held-unmapped';
  readonly baselinePhenotype: string;
  readonly effectivePhenotype: string | null;
  readonly baselineActivityScore: number | null;
  readonly effectiveActivityScore: number | null;
  readonly uncertaintyFlag: 'high-copy-saturation' | null;
  readonly appliedModifiers: readonly AppliedPhenoconversionModifier[];
}

export interface ComputeEffectivePhenotypeInput {
  readonly gene: PhenoconversionTargetGene;
  readonly baselinePhenotype: string;
  readonly baselineActivityScore: number | null;
  readonly medications: readonly ActiveOrRecentMedication[];
  readonly modifierRules: readonly PhenoconversionModifierRule[];
  readonly activityScoreRanges?: readonly ActivityScorePhenotypeRange[];
  /** ISO YYYY-MM-DD evaluation date for washout window checks. */
  readonly asOfDate: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseUtcDateMs(isoDate: string): number | null {
  if (!ISO_DATE.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function addDaysIso(isoDate: string, days: number): string {
  const ms = parseUtcDateMs(isoDate);
  if (ms === null) return isoDate;
  return new Date(ms + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Checks whether an active or recently stopped medication exerts a phenoconversion
 * effect on `asOfDate`, accounting for `rule.washoutWindowDays`.
 */
export function evaluateModifierWashout(
  med: ActiveOrRecentMedication,
  rule: PhenoconversionModifierRule,
  asOfDate: string,
): { readonly active: boolean; readonly residualWashoutUntil: string | null } {
  if (med.status === 'active') return { active: true, residualWashoutUntil: null };
  if (!med.stoppedAt || rule.washoutWindowDays <= 0) return { active: false, residualWashoutUntil: null };
  const stoppedMs = parseUtcDateMs(med.stoppedAt);
  const asOfMs = parseUtcDateMs(asOfDate);
  if (stoppedMs === null || asOfMs === null || asOfMs < stoppedMs) {
    return { active: false, residualWashoutUntil: null };
  }
  const elapsedDays = Math.floor((asOfMs - stoppedMs) / MS_PER_DAY);
  if (elapsedDays < rule.washoutWindowDays) {
    return { active: true, residualWashoutUntil: addDaysIso(med.stoppedAt, rule.washoutWindowDays) };
  }
  return { active: false, residualWashoutUntil: null };
}

function mapScoreToPhenotype(score: number, ranges: readonly ActivityScorePhenotypeRange[] | undefined): string | null {
  if (!ranges || ranges.length === 0) return null;
  for (const r of ranges) {
    if (score >= r.min && score <= r.max) return r.phenotype;
  }
  return null;
}

/**
 * Pure, dormant Step-2 deterministic phenoconversion engine.
 *
 * Not wired into the live recommendation engine or Spec 064 Step-1 notices;
 * gated behind future clinical & regulatory sign-off.
 *
 * Guarantees:
 * - Only `verified` modifier rules are applied (disputed rules are excluded).
 * - Non-stacking worst-case inhibitor precedence (`Math.min` multiplier).
 * - Simultaneous inhibitor + inducer on the same gene fails closed (`held-conflict`).
 * - High-copy UM (`baselineActivityScore >= 3.0`) + strong inhibitor flags `high-copy-saturation`.
 * - Baseline genotype phenotype and activity score are preserved verbatim alongside effective values.
 */
export function computeEffectivePhenotype(input: ComputeEffectivePhenotypeInput): PhenoconversionShiftResult {
  const matched: { rule: PhenoconversionModifierRule; residualWashoutUntil: string | null }[] = [];

  for (const rule of input.modifierRules) {
    if (rule.verificationState !== 'verified' || rule.targetGene !== input.gene) continue;
    for (const med of input.medications) {
      if (med.rxcui !== rule.rxcui) continue;
      const washout = evaluateModifierWashout(med, rule, input.asOfDate);
      if (washout.active) {
        matched.push({ rule, residualWashoutUntil: washout.residualWashoutUntil });
        break;
      }
    }
  }

  if (matched.length === 0) {
    return {
      status: 'unchanged',
      baselinePhenotype: input.baselinePhenotype,
      effectivePhenotype: input.baselinePhenotype,
      baselineActivityScore: input.baselineActivityScore,
      effectiveActivityScore: input.baselineActivityScore,
      uncertaintyFlag: null,
      appliedModifiers: [],
    };
  }

  const appliedModifiers: AppliedPhenoconversionModifier[] = matched.map(({ rule, residualWashoutUntil }) => ({
    rxcui: rule.rxcui,
    ingredient: rule.ingredient,
    effect: rule.effect,
    strength: rule.strength,
    evidenceCitation: rule.evidenceCitation,
    residualWashoutUntil,
  }));

  const hasInhibitor = matched.some((m) => m.rule.effect === 'inhibitor');
  const hasInducer = matched.some((m) => m.rule.effect === 'inducer');

  // Fail closed on simultaneous opposing enzymatic modifiers.
  if (hasInhibitor && hasInducer) {
    return {
      status: 'held-conflict',
      baselinePhenotype: input.baselinePhenotype,
      effectivePhenotype: null,
      baselineActivityScore: input.baselineActivityScore,
      effectiveActivityScore: null,
      uncertaintyFlag: null,
      appliedModifiers,
    };
  }

  // Activity-score multiplier pathway (e.g., CYP2D6 / CYP2C9 inhibitors).
  const scoreMultipliers = matched.map((m) => m.rule.activityScoreMultiplier).filter((v): v is number => v !== null);

  if (hasInhibitor && input.baselineActivityScore !== null && scoreMultipliers.length > 0) {
    const minMultiplier = Math.min(...scoreMultipliers);
    const hasStrongInhibitor = matched.some((m) => m.rule.strength === 'strong');
    const uncertaintyFlag = input.baselineActivityScore >= 3.0 && hasStrongInhibitor ? 'high-copy-saturation' : null;
    const effectiveAs = Number((input.baselineActivityScore * minMultiplier).toFixed(4));
    const shiftedPhenotype = mapScoreToPhenotype(effectiveAs, input.activityScoreRanges);

    if (!shiftedPhenotype) {
      return {
        status: 'held-unmapped',
        baselinePhenotype: input.baselinePhenotype,
        effectivePhenotype: null,
        baselineActivityScore: input.baselineActivityScore,
        effectiveActivityScore: effectiveAs,
        uncertaintyFlag,
        appliedModifiers,
      };
    }

    return {
      status: shiftedPhenotype === input.baselinePhenotype ? 'unchanged' : 'shifted',
      baselinePhenotype: input.baselinePhenotype,
      effectivePhenotype: shiftedPhenotype,
      baselineActivityScore: input.baselineActivityScore,
      effectiveActivityScore: effectiveAs,
      uncertaintyFlag,
      appliedModifiers,
    };
  }

  // Discrete phenotype shift pathway (e.g., CYP2C19 inhibitors or CYP inducers).
  const strongest = [...matched].sort((a, b) => (a.rule.strength === 'strong' ? -1 : b.rule.strength === 'strong' ? 1 : 0))[0]!;
  const shifted = strongest.rule.discreteShiftMap?.[input.baselinePhenotype] ?? null;
  if (!shifted) {
    return {
      status: 'held-unmapped',
      baselinePhenotype: input.baselinePhenotype,
      effectivePhenotype: null,
      baselineActivityScore: input.baselineActivityScore,
      effectiveActivityScore: null,
      uncertaintyFlag: null,
      appliedModifiers,
    };
  }

  return {
    status: shifted === input.baselinePhenotype ? 'unchanged' : 'shifted',
    baselinePhenotype: input.baselinePhenotype,
    effectivePhenotype: shifted,
    baselineActivityScore: input.baselineActivityScore,
    effectiveActivityScore: input.baselineActivityScore,
    uncertaintyFlag: null,
    appliedModifiers,
  };
}
