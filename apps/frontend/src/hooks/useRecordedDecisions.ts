import { useEffect, useMemo, useState } from 'react';
import type { GenomicCheck } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import type { PatientEvaluations } from '@/hooks/usePatientEvaluations';
import { basisIsActive, currentDecisionEntry, decisionStanding, readDecisionHistory } from '@/lib/clinicianDecisions';

export interface MedicineDecisions {
  decided: ReadonlySet<string>;
  pending: ReadonlySet<string>;
  partial: boolean;
  loading: boolean;
}

const empty: MedicineDecisions = { decided: new Set(), pending: new Set(), partial: false, loading: false };

/**
 * One history read per distinct recommendation. Only a verified current evaluation AND an active history without a
 * decision qualify for Review next, as in DecisionsNeeded. A failed read is never evidence of a missing decision.
 * Stored evaluations are refreshed on window focus and tab return. A replaced request cannot populate a newer list.
 */
export function useRecordedDecisions(patientId: string, checks: readonly GenomicCheck[], stored: PatientEvaluations | null, enabled: boolean) {
  const { apiFetch } = useAuth();
  const requests = useMemo(() => {
    if (!enabled || !stored) return null;
    const evaluations = new Map(stored.kind === 'loaded' ? stored.evaluations.map((evaluation) => [evaluation.id, evaluation]) : []);
    const unique = new Map<string, { resultId: string; evaluationId: string; recordId: string; eligible: boolean; matched: boolean }>();
    for (const check of checks) {
      for (const { resultId, evaluationId, outcome } of check.results) {
        if (outcome !== 'shown') continue;
        const evaluation = evaluations.get(evaluationId);
        const result = evaluation?.results.find((item) => item.id === resultId);
        unique.set(resultId, {
          resultId,
          evaluationId,
          // After a patient merge the evaluation may belong to the original chart.
          recordId: evaluation?.patientId ?? patientId,
          eligible: Boolean(evaluation && result && decisionStanding(evaluation, result).open),
          matched: result?.outcome === 'shown',
        });
      }
    }
    return [...unique.values()];
  }, [checks, enabled, patientId, stored]);
  const [answer, setAnswer] = useState<{ requests: typeof requests; value: MedicineDecisions } | null>(null);
  useEffect(() => {
    if (!requests?.length) return;
    const controller = new AbortController();
    const decided = new Set<string>();
    const pending = new Set<string>();
    let partial = false;
    void Promise.all(
      requests.map(async ({ resultId, evaluationId, recordId, eligible, matched }) => {
        try {
          const history = await readDecisionHistory(apiFetch, resultId, evaluationId, recordId, controller.signal);
          if (currentDecisionEntry(history)) decided.add(resultId);
          else if (!matched || history.currentDecisionId) partial = true;
          else if (eligible && basisIsActive(history)) pending.add(resultId);
        } catch {
          partial = true;
        }
      }),
    ).then(() => {
      if (!controller.signal.aborted) setAnswer({ requests, value: { decided, pending, partial, loading: false } });
    });
    return () => controller.abort();
  }, [apiFetch, requests]);
  if (answer && answer.requests === requests) return answer.value;
  return enabled && (!stored || requests?.length) ? { ...empty, loading: true } : empty;
}
