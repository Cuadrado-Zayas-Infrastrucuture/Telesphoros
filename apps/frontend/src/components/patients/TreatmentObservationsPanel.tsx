import { useCallback, useEffect, useState } from 'react';
import type { TreatmentEpisodeDto, TreatmentObservationList } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import {
  ADHERENCE_LABELS,
  INSTRUMENT_LABELS,
  OBSERVATION_KIND_LABELS,
  OBSERVATION_SOURCE_LABELS,
  OUTCOME_CATEGORY_LABELS,
  readTreatmentObservations,
} from '@/lib/treatmentEpisodes';
import { TreatmentObservationForm } from './TreatmentObservationForm';

export function TreatmentObservationsPanel({
  patientId,
  episode,
  canWrite,
  onObservationSaved,
}: {
  patientId: string;
  episode: TreatmentEpisodeDto;
  canWrite: boolean;
  onObservationSaved: () => void;
}) {
  const { apiFetch } = useAuth();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<TreatmentObservationList | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(() => {
    setLoading(true);
    setError(false);
    setAttempt((value) => value + 1);
  }, []);

  const go = useCallback((nextPage: number) => {
    setLoading(true);
    setPage(nextPage);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    readTreatmentObservations(apiFetch, patientId, episode.episodeId, { page }, controller.signal)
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
  }, [apiFetch, patientId, episode.episodeId, page, attempt]);

  return (
    <div className="flex flex-col gap-3 pt-2">
      {adding ? (
        <TreatmentObservationForm
          patientId={patientId}
          episode={episode}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
            onObservationSaved();
          }}
        />
      ) : (
        canWrite && (
          <div>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              Record observation
            </Button>
          </div>
        )
      )}
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm">
            Observations could not be loaded.
          </p>
          <Button size="sm" variant="outline" onClick={reload}>
            Retry observations
          </Button>
        </div>
      ) : !data ? (
        <ContentSkeleton label="Loading observations…" variant="list" />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No observations recorded for this episode yet.</p>
      ) : (
        <>
          <ol aria-label={`Observations for ${episode.drugName}`} className="flex flex-col gap-3">
            {data.items.map((obs) => (
              <li key={obs.id} className="border-l border-border pl-3 text-sm">
                <p className="font-medium">
                  {OBSERVATION_KIND_LABELS[obs.observationKind]} · {obs.observedOn} · {OUTCOME_CATEGORY_LABELS[obs.outcomeCategory]}
                </p>
                {(obs.instrumentCode || obs.scoreValue !== null || obs.severityGrade !== null) && (
                  <p className="text-muted-foreground">
                    {obs.instrumentCode ? INSTRUMENT_LABELS[obs.instrumentCode] : ''}
                    {obs.instrumentVersion ? ` v${obs.instrumentVersion}` : ''}
                    {obs.codingSystem && obs.codingCode ? ` (${obs.codingSystem}: ${obs.codingCode})` : ''}
                    {obs.scoreValue !== null && obs.scoreUnitUcum ? `${obs.instrumentCode ? ': ' : ''}${obs.scoreValue} ${obs.scoreUnitUcum}` : ''}
                    {obs.severityGrade !== null && (
                      <span className={obs.severityGrade >= 3 ? ' font-medium text-destructive' : ' font-medium text-warning'}>
                        {obs.instrumentCode || obs.scoreValue !== null ? ' · ' : ''}CTCAE Grade {obs.severityGrade}
                      </span>
                    )}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Adherence: {ADHERENCE_LABELS[obs.adherence]} · {OBSERVATION_SOURCE_LABELS[obs.source]}
                </p>
                {obs.noteRedacted ? <p className="text-xs text-muted-foreground">Note redacted.</p> : obs.note ? <p className="text-xs">{obs.note}</p> : null}
              </li>
            ))}
          </ol>
          {(page > 1 || data.hasMore) && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={loading || page === 1} onClick={() => go(page - 1)}>
                Previous observations
              </Button>
              <Button size="sm" variant="outline" disabled={loading || !data.hasMore} onClick={() => go(page + 1)}>
                More observations
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
