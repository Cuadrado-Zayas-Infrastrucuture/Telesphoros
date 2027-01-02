import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { PatientCodeSearch } from '@/components/patients/PatientCodeSearch';
import { useTypedPatientSearch } from '@/hooks/useTypedPatientSearch';
import { patientSummary } from '@/lib/patientSummary';
import { SEARCHING_ALL, searchedAll } from '@/lib/patientSearchWords';

/** How many matches show before More matches. */
const SHOWN = 5;

/**
 * Home's way to a patient (spec 066, the simpler Home): one field that always searches every patient. For a person in a hurry, a whole
 * code and Enter opens that patient. Part of a code never opens anything, even with one match: the person chooses from the list, so a code that
 * looks like another is not opened by accident. The code typed in full comes first in that list.
 * Only a 200 says every patient was searched, and a failure says so, with Retry (spec 040 PS-10).
 */
export function HomePatientSearch({ children }: { children: ReactNode }) {
  const id = useId();
  const { typed, text, state, waiting, type, submit, search, more } = useTypedPatientSearch();
  const [expanded, setExpanded] = useState(false);
  const found = state.status === 'found' ? state : null;
  const same = (label: string) => label.toLowerCase() === text.toLowerCase();
  const matches = found ? [...found.patients.filter((patient) => same(patient.label)), ...found.patients.filter((patient) => !same(patient.label))] : [];
  const exact = matches[0] && same(matches[0].label) ? matches[0].id : null;
  // Enter can come before the answer: it is kept until the answer arrives, and forgotten when the text changes.
  const entered = useRef(false);
  const navigate = useNavigate();
  useEffect(() => {
    if (!found || !entered.current) return;
    entered.current = false;
    if (exact) void navigate(`/patients/${exact}`);
  }, [found, exact, navigate]);
  const shown = expanded ? matches : matches.slice(0, SHOWN);
  return (
    <form
      role="search"
      className="flex min-h-29 min-w-0 flex-col gap-1 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (exact) void navigate(`/patients/${exact}`);
        else if (!found || found.text !== text) {
          entered.current = true;
          submit();
        }
      }}
    >
      <label htmlFor={`${id}-text`} className="sr-only">
        Find a patient
      </label>
      <div className="flex items-start gap-2 sm:gap-3">
        <PatientCodeSearch
          id={`${id}-text`}
          value={typed}
          describedBy={state.status === 'refused' ? `${id}-refused` : `${id}-scope`}
          invalid={state.status === 'refused'}
          onChange={(value) => {
            setExpanded(false);
            entered.current = false;
            type(value);
          }}
        />
        {children}
      </div>
      {!text && state.status === 'idle' && <p className="py-2 text-muted-foreground">Search by patient code. Press Enter with an exact match to open the chart.</p>}
      {state.status === 'refused' && (
        <p id={`${id}-refused`} className="text-xs text-destructive">
          {state.message}
        </p>
      )}
      <p id={`${id}-scope`} aria-live="polite" className="text-sm text-muted-foreground tabular-nums empty:hidden">
        {waiting ? SEARCHING_ALL : found ? searchedAll(found.total) : ''}
      </p>
      {state.status === 'failed' && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-destructive">
            Patients could not be searched.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-control"
            aria-label="Retry searching all patients"
            onClick={() => {
              entered.current = false;
              search(state.text);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {waiting && !shown.length && (
        <div className="flex min-h-control items-center px-2">
          <Skeleton className="h-4 w-48 max-w-full" />
        </div>
      )}
      {shown.length > 0 && (
        <ul aria-label="Matching patients" className="patient-reveal divide-y divide-divider">
          {shown.map((patient) => (
            <li key={patient.id} className="flex flex-wrap items-center justify-between gap-x-3 rounded-md px-2 hover:bg-muted">
              <Link
                to={`/patients/${patient.id}`}
                className="flex min-h-control min-w-0 flex-auto items-center font-medium slashed-zero underline-offset-2 wrap-anywhere hover:underline"
              >
                {patient.label}
              </Link>
              {patientSummary(patient) && <span className="shrink-0 py-1 text-muted-foreground">{patientSummary(patient)}</span>}
            </li>
          ))}
        </ul>
      )}
      {found?.moreFailed && (
        <p role="alert" className="text-destructive">
          More matches could not be loaded. Please retry.
        </p>
      )}
      {found && (found.hasMore || shown.length < matches.length) && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-control self-start"
          pending={found.loadingMore}
          pendingLabel="Loading matches…"
          onClick={() => {
            entered.current = false;
            setExpanded(true);
            if (found.hasMore) more();
          }}
        >
          More matches
        </Button>
      )}
    </form>
  );
}
