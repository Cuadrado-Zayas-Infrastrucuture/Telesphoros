import { useEffect, useState } from 'react';
import type { EvaluationSummaryDto, GenomicCheck } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { currentDecisionEntry, readDecisionHistory } from '@/lib/clinicianDecisions';

const NONE: ReadonlySet<string> = new Set();

/**
 * The listed recommendations a decision is recorded on. Only what a history read says: a result whose history could not be read is left out, so the
 * list says nothing about it rather than something wrong (specs/066 5.2). Read again each time `enabled` turns true.
 *
 * The profile names an evaluation but not the record it is kept under, which after a merge need not be `patientId`. `evaluations`, the patient's
 * stored results, say it. Without them (they could not be read) each is taken as `patientId`'s own, and one that is not is left out.
 */
export function useRecordedDecisions(patientId: string, checks: readonly GenomicCheck[], evaluations: readonly EvaluationSummaryDto[], enabled: boolean): ReadonlySet<string> {
  const { apiFetch } = useAuth();
  const [decided, setDecided] = useState<ReadonlySet<string>>(NONE);
  const [refresh, setRefresh] = useState(0);
  const owner = new Map(evaluations.map((evaluation) => [evaluation.id, evaluation.patientId]));
  const wanted = checks
    .flatMap((check) => check.results.filter((result) => result.outcome === 'shown'))
    .map((result) => `${result.evaluationId} ${result.resultId} ${owner.get(result.evaluationId) ?? patientId}`)
    .join(',');
  useEffect(() => {
    if (!enabled || !wanted) return;
    const controller = new AbortController();
    void Promise.all(
      [...new Set(wanted.split(','))].map(async (item) => {
        const [evaluationId = '', resultId = '', recordId = ''] = item.split(' ');
        try {
          const history = await readDecisionHistory(apiFetch, resultId, evaluationId, recordId, controller.signal);
          return currentDecisionEntry(history) === null ? null : resultId;
        } catch {
          return null;
        }
      }),
    ).then((found) => {
      if (!controller.signal.aborted) setDecided(new Set(found.filter((id): id is string => id !== null)));
    });
    return () => controller.abort();
  }, [apiFetch, wanted, enabled, refresh]);
  useEffect(() => {
    if (!enabled) return;
    const reread = () => setRefresh((value) => value + 1);
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, [enabled]);
  return wanted ? decided : NONE;
}
