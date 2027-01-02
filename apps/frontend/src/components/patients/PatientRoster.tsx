import { Skeleton } from '@/components/ui/Skeleton';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DemographicsCompleteness } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { AttentionMarks } from '@/components/patients/AttentionMarks';
import { IncompleteWord } from '@/components/patients/IncompleteWord';
import { Button } from '@/components/ui/Button';
import { useTypedPatientSearch } from '@/hooks/useTypedPatientSearch';
import { useWorkspacePatients } from '@/hooks/useWorkspacePatients';
import { ChevronRight } from 'lucide-react';
import { PatientCodeSearch } from './PatientCodeSearch';
import { getCompleteness } from '@/lib/patientDemographics';
import { onPatientAdded } from '@/lib/workspaceEvents';
import { onFollowupsChanged } from '@/lib/patientFollowups';
import { readPatientAttention, type PatientAttention } from '@/lib/patientAttention';
import { patientSummary } from '@/lib/patientSummary';
import { SEARCHING_ALL, searchedAll } from '@/lib/patientSearchWords';

/** The sentence under the field: how far the list below has been searched. Only a 200 from the server says it searched them all while pages remain. */
function scopeSentence(loaded: number, hasMore: boolean, matches: number | null, progress: 'idle' | 'searching' | 'unanswered') {
  if (matches !== null) return searchedAll(matches);
  if (!hasMore) return `Typing searches all ${loaded} patients.`;
  if (progress === 'searching') return SEARCHING_ALL;
  return progress === 'unanswered' ? `Looked only through the ${loaded} patients loaded so far.` : 'Typing searches every patient.';
}

/**
 * The Patients page's roster (specs/034, from the panel's former list, specs/024 D2a): the synthetic labels, newest first, each a link to the
 * patient's page and marked "Incomplete" when its demographics are missing, under a line counting complete demographics.
 *
 * Finding a patient (spec 040 slice B, D4 as amended with spec 066): typing filters the loaded rows at once and, while more pages remain, asks
 * the server once the typing stops ("Search all patients", or Enter, asks at once). Only its 200 replaces the rows with the matches. Any other
 * answer keeps the loaded rows and their filter, and says the whole list was not searched, with Retry. Changing the text returns to the loaded rows.
 */
export function PatientRoster() {
  const { apiFetch } = useAuth();
  const { patients, loading, error, hasMore, loadMore } = useWorkspacePatients();
  const { typed: filter, text, state: search, waiting, type, submit, search: searchAll, more: moreMatches } = useTypedPatientSearch(hasMore);
  // undefined: not answered yet. null: no counts to show.
  const [counts, setCounts] = useState<DemographicsCompleteness | null | undefined>(undefined);
  // null: not answered yet, or the read failed (the badges are then left out, with no alert); a capped read also leaves them out.
  const [attention, setAttention] = useState<PatientAttention | null>(null);

  // The line is an extra: when the counts cannot be read (the in-memory store has none), it is left out, with no alert.
  const loadCounts = useCallback(
    (signal?: AbortSignal) => {
      getCompleteness(apiFetch, signal)
        .then(setCounts)
        .catch(() => {
          if (!signal?.aborted) setCounts(null);
        });
    },
    [apiFetch],
  );
  const loadAttention = useCallback(
    (signal?: AbortSignal) => {
      readPatientAttention(apiFetch, signal)
        .then((read) => setAttention(read.capped ? null : read.byPatient))
        .catch(() => {
          if (!signal?.aborted) setAttention(null);
        });
    },
    [apiFetch],
  );
  useEffect(() => {
    const controller = new AbortController();
    loadCounts(controller.signal);
    const stop = onPatientAdded(() => loadCounts(controller.signal));
    return () => {
      controller.abort();
      stop();
    };
  }, [loadCounts]);
  useEffect(() => {
    const controller = new AbortController();
    loadAttention(controller.signal);
    const stop = onFollowupsChanged(() => loadAttention(controller.signal));
    return () => {
      controller.abort();
      stop();
    };
  }, [loadAttention]);
  const found = search.status === 'found' ? search : null;
  const visible = found ? found.patients : patients?.filter((patient) => patient.label.toLowerCase().includes(text.toLowerCase()));
  const describedBy = search.status === 'refused' ? 'patient-roster-refused patient-roster-scope' : 'patient-roster-scope';

  return (
    <section aria-labelledby="patient-roster-heading" className="flex flex-col gap-3 rounded-xl border border-divider bg-panel p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 max-sm:min-h-14">
        <h2 id="patient-roster-heading" className="text-xl">
          Patient records
        </h2>
        {/* On a phone this line wraps under the heading. Its place is held while it loads, so the list below does not drop a line when it arrives. */}
        {counts === undefined && <Skeleton className="h-5 w-48 max-w-full" />}
        {counts && counts.patients > 0 && (
          <p className="text-sm text-muted-foreground tabular-nums">
            Demographics:{' '}
            <span className={counts.complete < counts.patients ? 'text-warning' : 'text-success'}>
              {counts.complete} of {counts.patients} complete
            </span>
          </p>
        )}
      </div>
      {patients && patients.length > 5 && (
        <form
          className="flex flex-col gap-1 border-b border-divider pb-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label className="font-medium" htmlFor="patient-roster-filter">
            Find a patient
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <PatientCodeSearch id="patient-roster-filter" value={filter} invalid={search.status === 'refused'} describedBy={describedBy} onChange={type} />
            {hasMore && (
              <Button type="submit" variant="outline" size="sm" className="min-h-control" pending={search.status === 'searching'} pendingLabel="Searching all patients…">
                Search all patients
              </Button>
            )}
          </div>
          {search.status === 'refused' && (
            <p id="patient-roster-refused" className="text-xs text-destructive">
              {search.message}
            </p>
          )}
          <p id="patient-roster-scope" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
            {scopeSentence(patients.length, hasMore, found ? found.total : null, waiting ? 'searching' : search.status === 'idle' ? 'idle' : 'unanswered')}
          </p>
          {search.status === 'failed' && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-destructive">
                {search.message}
              </p>
              <Button variant="ghost" size="sm" onClick={() => searchAll(search.text)} aria-label="Retry searching all patients">
                Retry
              </Button>
            </div>
          )}
        </form>
      )}
      {error && (
        <div className="flex flex-col items-start gap-1 text-sm">
          <p role="alert" className="text-destructive">
            {error}
          </p>
          <Button variant="ghost" size="sm" onClick={loadMore} aria-label="Retry patient list">
            Retry
          </Button>
        </div>
      )}
      {patients === null ? (
        !error && (
          <div role="status" className="-mt-2 flex flex-col py-0.5 pr-7 pl-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span className="sr-only">Loading patients…</span>
            <div className="flex min-h-control items-center sm:flex-1">
              <Skeleton className="h-4 w-full max-w-80" />
            </div>
            <Skeleton className="my-1 h-5 w-24" />
          </div>
        )
      ) : patients.length === 0 ? (
        <p className="text-sm text-muted-foreground">No patients yet.</p>
      ) : (
        <>
          <ul aria-label="Patients" className="patient-reveal -mt-2 flex flex-col divide-y divide-divider">
            {visible?.map((patient) => (
              <li
                key={patient.id}
                className="group relative flex min-w-0 flex-wrap items-center justify-between gap-x-3 py-0.5 pr-7 pl-2 text-sm transition-colors hover:bg-muted focus-within:bg-muted motion-reduce:transition-none"
              >
                {/* The whole row is the link's target, not just the code: easier to hit, and the hover shows which row will open. */}
                {/* The code is the identifier, so it is never cut: on a narrow screen the summary and the status move to a second line instead. */}
                <Link
                  to={`/patients/${patient.id}`}
                  className="flex min-h-control min-w-0 flex-auto items-center font-semibold text-foreground slashed-zero underline-offset-2 wrap-anywhere after:absolute after:inset-0 after:rounded-md group-hover:text-primary"
                >
                  {patient.label}
                </Link>
                {/* Beside the link, not inside it: the link's name stays the code that tests and tools find a patient by. */}
                {patientSummary(patient) && <span className="shrink-0 py-1 text-muted-foreground">{patientSummary(patient)}</span>}
                <AttentionMarks attention={attention} patientId={patient.id} />
                <IncompleteWord patient={patient} className="shrink-0 py-1" />
                <ChevronRight aria-hidden="true" className="pointer-events-none absolute right-1.5 size-4 text-muted-foreground group-hover:text-primary" />
              </li>
            ))}
          </ul>
          {visible?.length === 0 && !found && !waiting && (
            <p role="status" className="text-sm text-muted-foreground">
              No match among loaded patients.
            </p>
          )}
        </>
      )}
      {found?.moreFailed && (
        <p role="alert" className="text-sm text-destructive">
          More matches could not be loaded. Please retry.
        </p>
      )}
      {found?.hasMore && (
        <Button variant="outline" size="sm" className="self-start" pending={found.loadingMore} pendingLabel="Loading matches…" onClick={moreMatches}>
          More matches
        </Button>
      )}
      {hasMore && !error && !found && !waiting && (
        <Button variant="outline" size="sm" className="self-start" pending={loading} pendingLabel="Loading patients…" onClick={loadMore}>
          More patients
        </Button>
      )}
    </section>
  );
}
