import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { HomeFailure } from '@/components/workspace/HomeFailure';
import { HomeRow } from '@/components/workspace/HomeRow';
import { FileClock } from 'lucide-react';
import { HomeLoading } from './HomeLoading';
import { HomeSection } from '@/components/workspace/HomeSection';
import { holdLine, readHeldResults, type HeldResults, type HeldRow } from '@/lib/heldResults';

/** The reviewer's next steps for a row, each said once; null when none is specified. */
const nextSteps = (row: HeldRow) => [...new Set(row.holds.flatMap((hold) => hold.action ?? []))].join(' ') || null;

/** The link's name for a row that names drugs, whose visible letters are Tall Man. */
const plainName = (row: HeldRow) => [row.label ?? row.patientId, ...row.holds.map((hold) => holdLine(hold, 'ariaLabel')), nextSteps(row) ?? ''].join(' ').trim();

/**
 * The worklist's held results (spec 049 section 3): one line per current report with anything on hold, naming the held drugs unless the whole
 * report is held, with the reason and the next step in their fixed words, opening the patient's page, where the result is. It reads its own
 * route and fails on its own (WL-1, WL-2); an empty list says so in a fixed sentence (WL-3); a count is the server's (WL-4); and a route
 * switched off here is a state, with no retry (WL-7).
 */
export function HomeHeldResults() {
  const { apiFetch } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; held: HeldResults | null; failed: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    readHeldResults(apiFetch, controller.signal).then(
      (held) => {
        if (!controller.signal.aborted) setResult({ attempt, held, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ attempt, held: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, attempt]);
  const current = result?.attempt === attempt ? result : null;
  const held = current?.held;
  const rows = held?.state === 'listed' ? held.rows : [];
  const total = held?.state === 'listed' ? held.total : 0;
  return (
    <HomeSection icon={FileClock} name="Held results" quiet={rows.length === 0}>
      {current?.failed ? (
        <HomeFailure retry="Retry held results" onRetry={() => setAttempt((value) => value + 1)}>
          Held results could not be loaded.
        </HomeFailure>
      ) : !held ? (
        <HomeLoading label="Loading held results…" />
      ) : held.state === 'off' ? (
        <p className="text-muted-foreground">Held results cannot be shown in this environment. This does not mean no results are held.</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">No results are held.</p>
      ) : (
        <>
          <ul className="patient-reveal divide-y divide-divider">
            {rows.map((row) => (
              <HomeRow
                key={row.evaluationId}
                to={`/patients/${row.patientId}#patient-results`}
                who={row.label ?? row.patientId}
                isIdentifier={!row.label}
                label={row.holds.some((hold) => hold.drugs.length > 0) ? plainName(row) : undefined}
                what={row.holds.map((hold) => (
                  <span key={hold.message} className="block">
                    {holdLine(hold)}
                  </span>
                ))}
                detail={nextSteps(row)}
              />
            ))}
          </ul>
          {total > rows.length && (
            <Link className="inline-flex min-h-control items-center self-start text-primary underline-offset-2 hover:underline" to="/held-results">
              View all {total} reports with held results
            </Link>
          )}
          <p className="text-xs text-muted-foreground">A held result shows no guidance yet. Each line says why.</p>
        </>
      )}
    </HomeSection>
  );
}
