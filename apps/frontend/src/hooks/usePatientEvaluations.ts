import { useEffect, useState } from 'react';
import type { EvaluationSummaryDto } from '@telesphoros/shared-types';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { SubmitError } from '@/lib/api';
import { readPatientResults, RESULTS_PROCESSING_OFF } from '@/lib/clinicianDecisions';

export type PatientEvaluations = { kind: 'loaded'; evaluations: EvaluationSummaryDto[] } | { kind: 'off' } | { kind: 'failed' };

/**
 * Every stored evaluation of one patient, all pages. Read when `enabled` turns true and when the window is returned to, so a new or corrected
 * evaluation from another tab is not missed. A failed read replaces the earlier answer: an old list is never left looking current.
 */
export function usePatientEvaluations(patientId: string, enabled: boolean): PatientEvaluations | null {
  const { apiFetch } = useAuth();
  const [answer, setAnswer] = useState<PatientEvaluations | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const evaluations: EvaluationSummaryDto[] = [];
        const verified = new Set<string>();
        for (let page = 1, pages = 1; page <= pages; page += 1) {
          const list = await readPatientResults(apiFetch, patientId, page, controller.signal, verified);
          evaluations.push(...list.data);
          pages = list.meta.totalPages;
        }
        if (!controller.signal.aborted) setAnswer({ kind: 'loaded', evaluations });
      } catch (caught) {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        setAnswer({ kind: caught instanceof SubmitError && caught.message === RESULTS_PROCESSING_OFF ? 'off' : 'failed' });
      }
    })();
    return () => controller.abort();
  }, [apiFetch, patientId, enabled, refresh]);
  useEffect(() => {
    if (!enabled) return;
    const reread = () => setRefresh((value) => value + 1);
    window.addEventListener('focus', reread);
    return () => window.removeEventListener('focus', reread);
  }, [enabled]);
  return answer;
}
