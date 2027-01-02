import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { Button } from '@/components/ui/Button';
import { useTreatmentEpisodes } from '@/hooks/useTreatmentEpisodes';
import { DISCONTINUATION_REASON_LABELS, EPISODE_SOURCE_LABELS, EPISODE_STATUS_LABELS, ROUTE_LABELS } from '@/lib/treatmentEpisodes';

export function TreatmentEpisodeHistory({ patientId, episodeId }: { patientId: string; episodeId: string }) {
  const { data, error, loading, reload, page, go } = useTreatmentEpisodes(patientId, episodeId);
  return (
    <div className="flex flex-col gap-3 pt-2">
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm">
            Episode history could not be loaded.
          </p>
          <Button size="sm" variant="outline" onClick={reload}>
            Retry history
          </Button>
        </div>
      ) : !data ? (
        <ContentSkeleton label="Loading episode history…" variant="list" />
      ) : (
        <>
          <ol aria-label="Treatment episode history" className="flex flex-col gap-3">
            {[...data.items]
              .sort((a, b) => b.version - a.version)
              .map((entry) => (
                <li key={entry.id} className="border-l border-border pl-3 text-sm">
                  <p className="font-medium">
                    Version {entry.version}
                    {entry.current ? ' (current)' : ' (earlier)'} · {EPISODE_STATUS_LABELS[entry.status]}
                  </p>
                  <p className="text-muted-foreground">
                    {entry.doseValue !== null && entry.doseUnitUcum ? `${entry.doseValue} ${entry.doseUnitUcum} · ` : ''}
                    {ROUTE_LABELS[entry.route]} · {entry.frequency}
                    {entry.pgxGuided ? ' · PGx-guided' : ''}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Started {entry.startedOn}
                    {entry.endedOn ? ` · Ended ${entry.endedOn}` : ''}
                    {entry.discontinuationReason ? ` · ${DISCONTINUATION_REASON_LABELS[entry.discontinuationReason]}` : ''} · {EPISODE_SOURCE_LABELS[entry.source]}
                  </p>
                  {entry.noteRedacted ? <p className="text-xs text-muted-foreground">Note redacted.</p> : entry.note ? <p className="text-xs">{entry.note}</p> : null}
                </li>
              ))}
          </ol>
          {(page > 1 || data.hasMore) && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={loading || page === 1} onClick={() => go(page - 1)}>
                Previous history
              </Button>
              <Button size="sm" variant="outline" disabled={loading || !data.hasMore} onClick={() => go(page + 1)}>
                More history
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
