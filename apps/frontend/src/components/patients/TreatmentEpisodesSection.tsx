import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { drugPresentation, type TreatmentEpisodeDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Tooltip } from '@/components/arc/Tooltip';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { InfoButton } from '@/components/ui/InfoButton';
import { useTreatmentEpisodeRecording, useTreatmentEpisodes } from '@/hooks/useTreatmentEpisodes';
import {
  DISCONTINUATION_REASON_LABELS,
  EPISODE_SOURCE_LABELS,
  EPISODE_STATUS_LABELS,
  OUTCOME_CATEGORY_LABELS,
  ROUTE_LABELS,
  TREATMENT_EPISODES_PAUSED_MESSAGE,
} from '@/lib/treatmentEpisodes';
import { TreatmentEpisodeForm } from './TreatmentEpisodeForm';
import { TreatmentEpisodeHistory } from './TreatmentEpisodeHistory';
import { TreatmentObservationsPanel } from './TreatmentObservationsPanel';

export function TreatmentEpisodesSection({ patientId }: { patientId: string }) {
  const { roles } = useAuth();
  const { hash } = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (hash === '#treatment-episodes') {
      heading.current?.scrollIntoView?.({ block: 'start' });
      heading.current?.focus({ preventScroll: true });
    }
  }, [hash, patientId]);

  const clinician = roles.includes('clinician');
  const paused = useTreatmentEpisodeRecording() === 'paused';
  const canWrite = clinician && !paused;
  const { data, error, loading, reload, page, go } = useTreatmentEpisodes(patientId);

  const [about, setAbout] = useState(false);
  const [editing, setEditing] = useState<{ entry?: TreatmentEpisodeDto } | null>(null);
  const [openObservations, setOpenObservations] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  return (
    <section id="treatment-episodes" aria-labelledby="treatment-episodes-heading" className="flex flex-col gap-4 border-t border-border pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h2 ref={heading} tabIndex={-1} id="treatment-episodes-heading" className="text-lg font-semibold">
            Treatment episodes
          </h2>
          <InfoButton label="About treatment episodes" open={about} controls="treatment-episodes-about" onToggle={() => setAbout((value) => !value)} />
        </div>
        <Tooltip label="Refresh treatment episodes">
          <Button variant="ghost" size="sm" className="px-0" aria-label="Refresh treatment episodes" disabled={loading || Boolean(editing)} onClick={reload}>
            <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
          </Button>
        </Tooltip>
      </div>
      {about && (
        <p id="treatment-episodes-about" className="text-sm text-muted-foreground">
          Track structured treatment courses and baseline, follow-up, adverse-event and discontinuation observations linked to recorded medications.
        </p>
      )}
      {savedMessage && (
        <p role="status" className="text-sm">
          {savedMessage}
        </p>
      )}
      {paused && clinician && <p className="text-sm">{TREATMENT_EPISODES_PAUSED_MESSAGE}</p>}
      {editing ? (
        <TreatmentEpisodeForm
          key={editing.entry?.id ?? 'new'}
          patientId={patientId}
          initial={editing.entry}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setSavedMessage('Treatment episode saved.');
            reload();
          }}
        />
      ) : (
        canWrite && (
          <div>
            <Button
              size="sm"
              onClick={() => {
                setSavedMessage(null);
                setEditing({});
              }}
            >
              Start treatment episode
            </Button>
          </div>
        )
      )}
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm">
            Treatment episodes could not be loaded.
          </p>
          <Button size="sm" variant="outline" onClick={reload}>
            Retry treatment episodes
          </Button>
        </div>
      ) : !data ? (
        <ContentSkeleton label="Loading treatment episodes…" variant="list" />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No treatment episodes recorded yet.</p>
      ) : (
        <>
          <ul aria-label="Treatment episodes" className="divide-y divide-border border-y border-border">
            {data.items.map((episode) => {
              const displayDrug = drugPresentation({ name: episode.drugName }).displayName;
              const statusTone =
                episode.status === 'active'
                  ? 'text-success'
                  : episode.status === 'discontinued'
                    ? 'text-destructive'
                    : episode.status === 'paused'
                      ? 'text-warning'
                      : 'text-foreground';
              return (
                <li key={episode.episodeId} className="flex flex-col gap-2 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="font-medium">{displayDrug}</p>
                    <p className="text-sm">
                      <span className={`font-medium ${statusTone}`}>{EPISODE_STATUS_LABELS[episode.status]}</span>
                      {episode.pgxGuided && <span className="text-muted-foreground"> · PGx-guided</span>}
                    </p>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {episode.doseValue !== null && episode.doseUnitUcum ? `${episode.doseValue} ${episode.doseUnitUcum} · ` : ''}
                    {ROUTE_LABELS[episode.route]} · {episode.frequency}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Started {episode.startedOn}
                    {episode.endedOn ? ` · Ended ${episode.endedOn}` : ''}
                    {episode.discontinuationReason ? ` · ${DISCONTINUATION_REASON_LABELS[episode.discontinuationReason]}` : ''} · {EPISODE_SOURCE_LABELS[episode.source]} · Version{' '}
                    {episode.version}
                  </p>
                  {episode.indicationDisplay && (
                    <p className="text-xs text-muted-foreground">
                      Indication: {episode.indicationDisplay}
                      {episode.indicationSystem && episode.indicationCode ? ` (${episode.indicationSystem}: ${episode.indicationCode})` : ''}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {episode.hasBaseline ? 'Baseline recorded' : 'No baseline'} · {episode.observationCount} {episode.observationCount === 1 ? 'observation' : 'observations'}
                    {episode.latestOutcomeCategory ? ` · Latest outcome: ${OUTCOME_CATEGORY_LABELS[episode.latestOutcomeCategory]}` : ''}
                  </p>
                  {episode.noteRedacted ? <p className="text-xs text-muted-foreground">Note redacted.</p> : episode.note ? <p className="text-xs">{episode.note}</p> : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={openObservations === episode.episodeId}
                      onClick={() => setOpenObservations(openObservations === episode.episodeId ? null : episode.episodeId)}
                    >
                      Observations ({episode.observationCount})
                    </Button>
                    {canWrite && !editing && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSavedMessage(null);
                          setEditing({ entry: episode });
                        }}
                      >
                        Update episode
                      </Button>
                    )}
                    {episode.version > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={openHistory === episode.episodeId}
                        onClick={() => setOpenHistory(openHistory === episode.episodeId ? null : episode.episodeId)}
                      >
                        History
                      </Button>
                    )}
                  </div>
                  {openObservations === episode.episodeId && (
                    <TreatmentObservationsPanel
                      patientId={patientId}
                      episode={episode}
                      canWrite={canWrite}
                      onObservationSaved={() => {
                        setSavedMessage('Observation saved.');
                        reload();
                      }}
                    />
                  )}
                  {openHistory === episode.episodeId && <TreatmentEpisodeHistory patientId={patientId} episodeId={episode.episodeId} />}
                </li>
              );
            })}
          </ul>
          {(page > 1 || data.hasMore) && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={loading || page === 1} onClick={() => go(page - 1)}>
                Previous episodes
              </Button>
              <Button size="sm" variant="outline" disabled={loading || !data.hasMore} onClick={() => go(page + 1)}>
                More episodes
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
