import { useEffect, useState } from 'react';
import type { GenomicCheck } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { currentDecisionEntry, readDecisionHistory } from '@/lib/clinicianDecisions';

const NONE: ReadonlySet<string> = new Set();

/**
 * The listed recommendations a decision is recorded on. Only what a history read says: a result whose history could not be read is left out, so the
 * list says nothing about it rather than something wrong (specs/066 5.2). Read again each time `enabled` turns true.
 */
export function useRecordedDecisions(patientId: string, checks: readonly GenomicCheck[], enabled: boolean): ReadonlySet<string> {
  const { apiFetch } = useAuth();
  const [decided, setDecided] = useState<ReadonlySet<string>>(NONE);
  const wanted = checks.flatMap((check) => check.results.filter((result) => result.outcome === 'shown').map((result) => `${result.evaluationId} ${result.resultId}`)).join(',');
  useEffect(() => {
    if (!enabled || !wanted) return;
    const controller = new AbortController();
    void Promise.all(
      [...new Set(wanted.split(','))].map(async (pair) => {
        const [evaluationId = '', resultId = ''] = pair.split(' ');
        try {
          const history = await readDecisionHistory(apiFetch, resultId, evaluationId, patientId, controller.signal);
          return currentDecisionEntry(history) === null ? null : resultId;
        } catch {
          return null;
        }
      }),
    ).then((found) => {
      if (!controller.signal.aborted) setDecided(new Set(found.filter((id): id is string => id !== null)));
    });
    return () => controller.abort();
  }, [apiFetch, patientId, wanted, enabled]);
  return decided;
}
