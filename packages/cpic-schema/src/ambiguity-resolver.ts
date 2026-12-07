import type { CpicStrength, Outcome, ReasonCode, VerificationState } from './vocabulary';

/**
 * Deterministic equivalence key for a verified CPIC prescribing action.
 * Two candidate diplotypes are action-equivalent ONLY when every field matches identically.
 */
export interface ActionEquivalenceKey {
  readonly outcome: 'shown' | 'no-published-recommendation';
  readonly guidelineId: string;
  readonly guidelineVersion: string;
  readonly cpicStrength: CpicStrength;
  readonly canonicalActionCode: string;
  readonly cellSha256: string;
}

export interface SingleCandidateEvaluation {
  readonly diplotype: string;
  readonly effectivePhenotype: string | null;
  readonly outcome: Outcome;
  readonly verificationState: VerificationState | null;
  readonly reasonCode: ReasonCode | null;
  readonly actionKey: ActionEquivalenceKey | null;
  readonly recommendationText: string | null;
}

export interface CandidateAuditSummary {
  readonly diplotype: string;
  readonly effectivePhenotype: string | null;
  readonly outcome: Outcome;
  readonly canonicalActionCode: string | null;
  readonly cpicStrength: CpicStrength | null;
  readonly reasonCode: ReasonCode | null;
}

export type AmbiguityResolutionResult =
  | {
      readonly resolution: 'resolved-by-action-equivalence';
      readonly outcome: 'shown' | 'no-published-recommendation';
      readonly actionKey: ActionEquivalenceKey;
      readonly recommendationText: string | null;
      readonly suppressedNoise: true;
      readonly candidateCount: number;
      readonly candidatesEvaluated: readonly CandidateAuditSummary[];
    }
  | {
      readonly resolution: 'held-divergent-action' | 'held-candidate-blocked' | 'held-invalid-candidates';
      readonly outcome: 'held';
      readonly blockingReasonCode: ReasonCode | null;
      readonly suppressedNoise: false;
      readonly candidateCount: number;
      readonly candidatesEvaluated: readonly CandidateAuditSummary[];
    };

const MAX_CANDIDATE_DIPLOTYPES = 20;

function fingerprintKey(key: ActionEquivalenceKey): string {
  return [key.outcome, key.guidelineId, key.guidelineVersion, key.cpicStrength, key.canonicalActionCode, key.cellSha256].join('|');
}

function toAuditSummary(evalResult: SingleCandidateEvaluation): CandidateAuditSummary {
  return {
    diplotype: evalResult.diplotype,
    effectivePhenotype: evalResult.effectivePhenotype,
    outcome: evalResult.outcome,
    canonicalActionCode: evalResult.actionKey?.canonicalActionCode ?? null,
    cpicStrength: evalResult.actionKey?.cpicStrength ?? null,
    reasonCode: evalResult.reasonCode,
  };
}

/**
 * Pure, fail-closed Ambiguity-to-Action Resolver.
 *
 * When an upstream caller (e.g., AlleleTyper or DRAGEN) emits an unphased or
 * multi-candidate diplotype set, this resolver evaluates every candidate and:
 * - Suppresses hold noise (`resolved-by-action-equivalence`) ONLY when 100% of
 *   candidates resolve to a `verified` cell with the exact same `ActionEquivalenceKey`.
 * - Fails closed (`held-candidate-blocked`, `held-divergent-action`, or
 *   `held-invalid-candidates`) with zero leaked wording whenever any candidate is
 *   held/abstained/disputed/unverified or candidates map to divergent prescribing actions.
 */
export function resolveAmbiguousDiplotypes(candidates: readonly string[], evaluateSingle: (diplotype: string) => SingleCandidateEvaluation): AmbiguityResolutionResult {
  const normalized = [...new Set(candidates.map((c) => c.trim()).filter((c) => c.length > 0))];

  if (normalized.length === 0 || normalized.length > MAX_CANDIDATE_DIPLOTYPES) {
    return {
      resolution: 'held-invalid-candidates',
      outcome: 'held',
      blockingReasonCode: 'malformed-diplotype',
      suppressedNoise: false,
      candidateCount: normalized.length,
      candidatesEvaluated: [],
    };
  }

  const evaluations = normalized.map((diplotype) => evaluateSingle(diplotype));
  const auditSummaries = evaluations.map(toAuditSummary);

  // Rule 1: Fail closed if ANY candidate is held, abstained, no-guideline, unverified, disputed, or lacks an actionKey.
  const blocked = evaluations.find((e) => (e.outcome !== 'shown' && e.outcome !== 'no-published-recommendation') || e.verificationState !== 'verified' || e.actionKey === null);
  if (blocked) {
    return {
      resolution: 'held-candidate-blocked',
      outcome: 'held',
      blockingReasonCode:
        blocked.reasonCode ?? (blocked.verificationState === 'disputed' ? 'cell-disputed' : blocked.verificationState === 'unverified' ? 'out-of-review-scope' : 'knowledge-gap'),
      suppressedNoise: false,
      candidateCount: normalized.length,
      candidatesEvaluated: auditSummaries,
    };
  }

  // Rule 2: Compare exact ActionEquivalenceKey across all candidates.
  const distinctKeys = new Map<string, ActionEquivalenceKey>();
  for (const e of evaluations) {
    distinctKeys.set(fingerprintKey(e.actionKey!), e.actionKey!);
  }

  // Rule 3: Resolve ONLY when 100% of candidates share one identical verified prescribing action.
  if (distinctKeys.size === 1) {
    const unified = evaluations[0]!;
    const key = unified.actionKey!;
    return {
      resolution: 'resolved-by-action-equivalence',
      outcome: key.outcome,
      actionKey: key,
      recommendationText: unified.recommendationText,
      suppressedNoise: true,
      candidateCount: normalized.length,
      candidatesEvaluated: auditSummaries,
    };
  }

  // Rule 4: Actions diverge -> Escalate to pharmacist triage (never leak partial wording).
  return {
    resolution: 'held-divergent-action',
    outcome: 'held',
    blockingReasonCode: null,
    suppressedNoise: false,
    candidateCount: normalized.length,
    candidatesEvaluated: auditSummaries,
  };
}
