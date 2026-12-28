import { useCallback, useEffect, useState } from 'react';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { readGenomicProfile, type GenomicProfileRead } from '@/lib/genomicProfile';

export interface GenomicProfileState {
  /** Null while it is first being read. */
  read: GenomicProfileRead | null;
  failed: boolean;
  /** After a failure: clears it and reads again. */
  retry: () => void;
  /** Reads again in place, so what is on screen stays until the new answer is here. */
  refresh: () => void;
}

/** One read of a patient's genomic profile, shared by the tabs that show it, so they can never disagree. Not read while `enabled` is false. */
export function useGenomicProfile(patientId: string, enabled = true): GenomicProfileState {
  const { apiFetch } = useAuth();
  const [read, setRead] = useState<GenomicProfileRead | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    readGenomicProfile(apiFetch, patientId, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setFailed(false);
          setRead(result);
        }
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        setFailed(true);
      });
    return () => controller.abort();
  }, [apiFetch, patientId, attempt, enabled]);
  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  const retry = useCallback(() => {
    setFailed(false);
    setRead(null);
    setAttempt((n) => n + 1);
  }, []);
  return { read, failed, retry, refresh };
}
