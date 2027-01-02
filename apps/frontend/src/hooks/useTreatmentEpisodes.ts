import { useCallback, useEffect, useState } from 'react';
import type { TreatmentEpisodeList } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { onTreatmentEpisodesChanged, readTreatmentEpisodeAvailability, readTreatmentEpisodes, type TreatmentEpisodeRecording } from '@/lib/treatmentEpisodes';

/** Whether this environment records treatment episodes; 'unknown' until the API answers, and when it cannot. */
export function useTreatmentEpisodeRecording(): TreatmentEpisodeRecording {
  const { apiFetch } = useAuth();
  const [recording, setRecording] = useState<TreatmentEpisodeRecording>('unknown');
  useEffect(() => {
    const controller = new AbortController();
    readTreatmentEpisodeAvailability(apiFetch, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setRecording(value);
      })
      .catch(() => {
        /* Session end is handled by the request that surfaces it; availability stays 'unknown'. */
      });
    return () => controller.abort();
  }, [apiFetch]);
  return recording;
}

export function useTreatmentEpisodes(patientId: string, episodeId?: string) {
  const { apiFetch } = useAuth();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<TreatmentEpisodeList | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    readTreatmentEpisodes(apiFetch, patientId, { page, episodeId }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setError(false);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(true);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [apiFetch, patientId, episodeId, page, attempt]);

  const reload = useCallback(() => {
    setLoading(true);
    setError(false);
    setAttempt((value) => value + 1);
  }, []);

  const go = useCallback((nextPage: number) => {
    setLoading(true);
    setPage(nextPage);
  }, []);

  useEffect(() => onTreatmentEpisodesChanged(reload), [reload]);

  return { data, error, loading, reload, page, go };
}
