import { useEffect, useState } from 'react';
import type { TreatmentEpisodeSummary } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { onTreatmentEpisodesChanged, readTreatmentEpisodeSummary } from '@/lib/treatmentEpisodes';

const outcomeCategories = [
  ['improved', 'Improved'],
  ['unchanged', 'Unchanged'],
  ['worsened', 'Worsened'],
  ['adverseEventStop', 'Stopped — adverse event'],
  ['lackOfEfficacyStop', 'Stopped — lack of efficacy'],
  ['completed', 'Completed'],
  ['notAssessed', 'Not assessed'],
  ['noObservation', 'No observation recorded'],
] as const;

export function TreatmentEpisodeSummaryPanel() {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<TreatmentEpisodeSummary | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    readTreatmentEpisodeSummary(apiFetch, controller.signal)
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
  }, [apiFetch, revision]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setRevision((value) => value + 1);
    };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const stop = onTreatmentEpisodesChanged(refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      stop();
    };
  }, []);

  return (
    <section id="treatment-episode-summary" aria-label="Treatment episode outcomes" className="flex flex-col gap-3 border-b border-border py-4">
      <p className="text-sm text-muted-foreground">
        Latest recorded outcome per treatment episode across the clinic (one vote per episode, with explicit patient and episode denominators).
      </p>
      {error ? (
        <p role="alert" className="text-sm">
          Treatment episode summary is unavailable. Counts could not be verified.
        </p>
      ) : !data ? (
        <div className="text-sm">
          <ContentSkeleton label="Loading treatment episode summary…" variant="message" />
        </div>
      ) : data.distinctEpisodes === 0 ? (
        <p className="text-sm max-sm:min-h-10">No treatment episodes recorded yet.</p>
      ) : (
        <>
          <p className="text-sm font-medium tabular-nums">
            {data.distinctEpisodes} {data.distinctEpisodes === 1 ? 'episode' : 'episodes'} across {data.distinctPatients} {data.distinctPatients === 1 ? 'patient' : 'patients'} ·{' '}
            {data.pgxGuidedEpisodes} PGx-guided
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Baseline recorded: {data.episodesWithBaseline} · Paired baseline and follow-up: {data.episodesWithBaselineAndFollowup} · Adverse events: {data.adverseEventEpisodes} (
            {data.severeAdverseEventEpisodes} severe grade 3–5)
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Status: {data.byStatus.active} active · {data.byStatus.paused} paused · {data.byStatus.completed} completed · {data.byStatus.discontinued} discontinued
          </p>
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">Latest outcome per treatment episode, all time. Bar lengths use the total distinct episode count.</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left font-medium">
                  Latest episode outcome
                </th>
                <th scope="col" className="w-16 text-right font-medium">
                  Episodes
                </th>
              </tr>
            </thead>
            <tbody>
              {outcomeCategories.map(([key, label]) => (
                <tr key={key}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    {label}
                    <svg aria-hidden="true" focusable="false" viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-1 h-2 w-full rounded-sm">
                      <rect width="100" height="6" className="fill-muted" />
                      <rect width={(100 * data.byLatestOutcome[key]) / data.distinctEpisodes} height="6" className="fill-foreground" />
                    </svg>
                  </th>
                  <td className="text-right tabular-nums">{data.byLatestOutcome[key]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">Recorded observations do not establish treatment effectiveness.</p>
        </>
      )}
      {!error && data && (
        <p className="text-xs text-muted-foreground">
          Updated <time dateTime={data.asOf}>{new Date(data.asOf).toLocaleString()}</time>
        </p>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={loading}
        onClick={() => {
          setLoading(true);
          setRevision((value) => value + 1);
        }}
      >
        {error ? 'Retry treatment episode summary' : 'Refresh treatment episode summary'}
      </Button>
    </section>
  );
}
