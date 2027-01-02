import { useEffect, useState } from 'react';
import { ChartNoAxesGantt, List } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import type { ClinicianDecisionHistoryDto, FollowupDto, PatientDto, PatientLinkDto, PatientMedicationDto } from '@telesphoros/shared-types';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { FOLLOWUP_READ_ROLES } from '@/auth/roles';
import { TimelineIcon } from './TimelineIcon';
import { TimelineEntry } from './TimelineEntry';
import { VisualTimeline } from './VisualTimeline';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { type ApiFetch } from '@/lib/api';
import { readDecisionHistory, readPatientResults } from '@/lib/clinicianDecisions';
import { listReports } from '@/lib/ownedStorageApi';
import { readMedications } from '@/lib/patientMedications';
import { readPatientLink } from '@/lib/patientLink';
import type { DemographicsRead } from '@/lib/patientDemographics';
import { readFollowups } from '@/lib/patientFollowups';
import { buildTimeline, pageTimeline, TIMELINE_PAGE_SIZE, type TimelineBuild, type TimelineInput, type TimelineSourceKey } from '@/lib/patientTimeline';
import { TIMELINE_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

/** What one load of the timeline found, and what each of its reads could not answer. */
type TimelineLoad = Omit<TimelineInput, 'patient' | 'demographics'>;

/** Per-item reads (one per report, result, thread and medication version) stop at fifty in total; the sources that hit the cap are named. */
const PER_ITEM_READ_CAP = 50;

/**
 * The first slice reads only what the page already reads, plus bounded per-item reads for the visible window (spec §5): one link read per
 * report, one decision history per result, one history per follow-up thread, one read per earlier medication version. No bulk endpoints, no
 * new endpoint. A failed read of one source names that source and leaves the rest standing. Links whose route is switched off in this
 * environment are left out without a line: retrying cannot bring them back.
 */
async function loadTimeline(apiFetch: ApiFetch, patientId: string, signal: AbortSignal, selectedThreadId: string | null, canReadFollowups: boolean): Promise<TimelineLoad> {
  const failures: TimelineSourceKey[] = [];
  const partials: TimelineSourceKey[] = [];
  const capped: TimelineSourceKey[] = [];
  const fail = (source: TimelineSourceKey) => {
    if (!failures.includes(source)) failures.push(source);
  };
  const [reports, evaluations, followups, medications] = await Promise.allSettled([
    listReports(apiFetch, 1, signal, patientId, 'newest'),
    readPatientResults(apiFetch, patientId, 1, signal),
    canReadFollowups ? readFollowups(apiFetch, patientId, 1, undefined, signal) : null,
    readMedications(apiFetch, patientId, signal),
  ]);
  const reportsPage = reports.status === 'fulfilled' ? reports.value : null;
  if (reports.status === 'rejected') fail('reports');
  else if (reportsPage !== null && reportsPage.meta.totalPages > 1) partials.push('reports');
  const evaluationsPage = evaluations.status === 'fulfilled' ? evaluations.value : null;
  if (evaluations.status === 'rejected') fail('evaluations');
  else if (evaluationsPage !== null && evaluationsPage.meta.totalPages > 1) partials.push('evaluations');
  const followupsPage = followups.status === 'fulfilled' ? followups.value : null;
  if (followups.status === 'rejected') fail('followups');
  else if (followupsPage !== null && followupsPage.hasMore) partials.push('followups');
  const medicationsList = medications.status === 'fulfilled' ? medications.value : null;
  if (medications.status === 'rejected') fail('medications');

  // The cap is shared across the per-item sources, in this order; a source that gets none of its reads, or only some of them, is named.
  let used = 0;
  let stopped = false;
  const take = (source: TimelineSourceKey, wanted: number): number => {
    if (stopped) {
      if (!capped.includes(source)) capped.push(source);
      return 0;
    }
    const allowed = Math.min(wanted, PER_ITEM_READ_CAP - used);
    used += allowed;
    if (allowed < wanted) {
      stopped = true;
      if (!capped.includes(source)) capped.push(source);
    }
    return allowed;
  };
  const isEnding = (error: unknown) => signal.aborted || error instanceof SessionEndedError;

  const links: PatientLinkDto[] = [];
  if (reportsPage) {
    const allowed = reportsPage.data.slice(0, take('reportLinks', reportsPage.data.length));
    const settled = await Promise.all(
      allowed.map(async (report) => {
        try {
          return await readPatientLink(apiFetch, report.id, signal);
        } catch (error) {
          if (isEnding(error)) throw error;
          fail('reportLinks');
          return null;
        }
      }),
    );
    links.push(...settled.filter((link): link is PatientLinkDto => link !== null));
  }

  const decisions: ClinicianDecisionHistoryDto[] = [];
  if (evaluationsPage) {
    const candidates = evaluationsPage.data.flatMap((evaluation) => evaluation.results.map((result) => ({ evaluation, result })));
    const allowed = candidates.slice(0, take('decisions', candidates.length));
    const settled = await Promise.all(
      allowed.map(async ({ evaluation, result }) => {
        try {
          return await readDecisionHistory(apiFetch, result.id, evaluation.id, evaluation.patientId, signal);
        } catch (error) {
          if (isEnding(error)) throw error;
          fail('decisions');
          return null;
        }
      }),
    );
    decisions.push(...settled.filter((history): history is ClinicianDecisionHistoryDto => history !== null));
  }

  const followupHistories: FollowupDto[] = [];
  if (followupsPage) {
    // The thread the page shows as selected (?followup=) is already read by the Selected follow-up section (FollowupEntry) on this page:
    // re-reading its history here would duplicate that read — the demo's retry flow counts selected-record reads, so the duplicate breaks
    // it. The list item still contributes the thread's latest version as a row, so the thread is not missing from the timeline.
    const threads = [...new Set(followupsPage.items.map((item) => item.threadId))].filter((threadId) => threadId !== selectedThreadId);
    const allowed = threads.slice(0, take('followupHistory', threads.length));
    const settled = await Promise.all(
      allowed.map(async (threadId) => {
        try {
          const history = await readFollowups(apiFetch, patientId, 1, threadId, signal);
          if (history.hasMore && !partials.includes('followupHistory')) partials.push('followupHistory');
          return history.items;
        } catch (error) {
          if (isEnding(error)) throw error;
          fail('followupHistory');
          return followupsPage.items.filter((item) => item.threadId === threadId);
        }
      }),
    );
    followupHistories.push(...settled.flat());
  }

  const medicationVersions: PatientMedicationDto[] = [];
  if (medicationsList) {
    const candidates: Array<{ entryId: string; version: number }> = [];
    for (const entry of medicationsList) for (let version = 1; version < entry.version; version += 1) candidates.push({ entryId: entry.entryId, version });
    const allowed = candidates.slice(0, take('medicationVersions', candidates.length));
    const settled = await Promise.all(
      allowed.map(async ({ entryId, version }) => {
        try {
          return await readMedications(apiFetch, patientId, signal, entryId, version);
        } catch (error) {
          if (isEnding(error)) throw error;
          fail('medicationVersions');
          return [];
        }
      }),
    );
    medicationVersions.push(...settled.flat());
  }
  return {
    reports: reportsPage,
    links,
    evaluations: evaluationsPage,
    decisions,
    followups: followupsPage,
    followupHistories,
    medications: medicationsList,
    medicationVersions,
    failures,
    partials,
    capped,
  };
}

/**
 * One patient's story in order, newest first (workflow item #11, first slice). Beside the sections, not instead of them: every row links
 * to the section and entry it came from, and the sections stay the only place anything is recorded or edited. The timeline records nothing.
 */
export function PatientTimeline({ patient, read }: { patient: PatientDto; read: DemographicsRead }) {
  const { apiFetch, roles } = useAuth();
  const canReadFollowups = roles.some((role) => FOLLOWUP_READ_ROLES.includes(role));
  const [visual, setVisual] = useState(false);
  const words = useWords(TIMELINE_WORDS);
  const [searchParams] = useSearchParams();
  const selectedThread = searchParams.get('followup');
  const [visible, setVisible] = useState(TIMELINE_PAGE_SIZE);
  const [attempt, setAttempt] = useState(0);
  // A correction can land while the page is open: re-read in place (no skeleton) on focus, when the tab is shown again, like the results list.
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<{ build: TimelineBuild; readAt: Date; canReadFollowups: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    loadTimeline(apiFetch, patient.id, controller.signal, selectedThread, canReadFollowups)
      .then((loaded) => {
        if (controller.signal.aborted) return;
        setData({ build: buildTimeline({ ...loaded, patient, demographics: read }, words), readAt: new Date(), canReadFollowups });
      })
      .catch((caught: unknown) => {
        // The reads fail per source inside the loader; only an aborted load or an ended session reaches here, and neither is a timeline failure.
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
      });
    return () => controller.abort();
  }, [apiFetch, patient, read, words, attempt, refresh, selectedThread, canReadFollowups]);
  useEffect(() => {
    const reread = () => {
      if (document.visibilityState === 'visible') setRefresh((value) => value + 1);
    };
    window.addEventListener('focus', reread);
    document.addEventListener('visibilitychange', reread);
    return () => {
      window.removeEventListener('focus', reread);
      document.removeEventListener('visibilitychange', reread);
    };
  }, []);
  const heading = (
    <h2 id="timeline-heading" className="text-lg font-semibold">
      {words.heading}
    </h2>
  );
  if (!data || data.canReadFollowups !== canReadFollowups) {
    return (
      <section aria-labelledby="timeline-heading" className="flex flex-col gap-4">
        {/* Preserve the focused heading at the same DOM position when the first read finishes. */}
        <div>
          <div>{heading}</div>
        </div>
        <ContentSkeleton label={words.loading} variant="list" />
      </section>
    );
  }
  const { build, readAt } = data;
  const { shown, hasMore } = pageTimeline(build.events, visible);
  return (
    <section aria-labelledby="timeline-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {heading}
          <p className="text-sm text-muted-foreground">{words.updated(readAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</p>
        </div>
        <div role="group" aria-label={words.view} className="flex gap-1 rounded-xl border border-divider bg-surface p-1">
          <Button
            size="sm"
            variant={visual ? 'ghost' : 'outline'}
            className="aria-pressed:border-divider aria-pressed:text-primary"
            aria-pressed={!visual}
            onClick={() => setVisual(false)}
          >
            <List size={16} aria-hidden />
            {words.list}
          </Button>
          <Button
            size="sm"
            variant={visual ? 'outline' : 'ghost'}
            className="aria-pressed:border-divider aria-pressed:text-primary"
            aria-pressed={visual}
            onClick={() => setVisual(true)}
          >
            <ChartNoAxesGantt size={16} aria-hidden />
            {words.visual}
          </Button>
        </div>
      </div>
      {build.failureLines.map((line) => (
        <p key={line} role="alert" className="text-sm text-destructive">
          {line}
        </p>
      ))}
      {build.partialLines.map((line) => (
        <p key={line} role="status" className="text-sm text-muted-foreground">
          {line}
        </p>
      ))}
      {build.cappedLines.map((line) => (
        <p key={line} role="status" className="text-sm text-muted-foreground">
          {line}
        </p>
      ))}
      {visual ? (
        <VisualTimeline readAt={readAt} events={build.events} words={words} canReadFollowups={canReadFollowups} />
      ) : (
        <ul aria-label={words.heading} className="patient-reveal divide-y divide-divider rounded-xl border border-divider bg-panel px-3 sm:px-4">
          {shown.map((event) => (
            <li key={event.key} className="flex min-h-control items-center gap-3 py-1 text-sm wrap-anywhere">
              <TimelineIcon event={event} />
              <TimelineEntry event={event} />
            </li>
          ))}
        </ul>
      )}
      {!visual && hasMore && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setVisible((value) => value + TIMELINE_PAGE_SIZE)}>
            {words.more}
          </Button>
        </div>
      )}
      {build.failureLines.length > 0 && (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setData(null);
              setAttempt((n) => n + 1);
            }}
          >
            {words.retry}
          </Button>
        </div>
      )}
    </section>
  );
}
