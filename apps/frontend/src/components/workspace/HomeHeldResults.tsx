import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { HomeFailure } from '@/components/workspace/HomeFailure';
import { HomeRow } from '@/components/workspace/HomeRow';
import { HomeSection } from '@/components/workspace/HomeSection';
import { readHeldResults, type HeldResults } from '@/lib/heldResults';

/**
 * The worklist's held results (spec 049 section 3): current results that show no guidance yet, each with the reason and the next step
 * in their fixed words, opening the patient's page, where the result is. It reads its own route and fails on its own (WL-1, WL-2); an empty list says so in
 * a fixed sentence (WL-3); a count is the server's (WL-4); and a route switched off here is a state, with no retry (WL-7).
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
    <HomeSection name="Held results" quiet={rows.length === 0}>
      {current?.failed ? (
        <HomeFailure retry="Retry held results" onRetry={() => setAttempt((value) => value + 1)}>
          Held results could not be loaded.
        </HomeFailure>
      ) : !held ? (
        <p className="text-muted-foreground">Loading held results…</p>
      ) : held.state === 'off' ? (
        <p className="text-muted-foreground">Held results cannot be shown in this environment. This does not mean no results are held.</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">No results are held.</p>
      ) : (
        <>
          <ul className="divide-y divide-divider">
            {rows.map((row) => (
              <HomeRow
                key={row.evaluationId}
                to={`/patients/${row.patientId}#patient-results`}
                who={row.label ?? row.patientId}
                isIdentifier={!row.label}
                what={row.holdMessage}
                detail={row.holdAction}
              />
            ))}
          </ul>
          {total > rows.length && (
            <Link className="inline-flex min-h-control items-center self-start text-primary underline-offset-2 hover:underline" to="/held-results">
              View all {total} held results
            </Link>
          )}
          <p className="text-xs text-muted-foreground">A held result shows no guidance yet. Each line says why.</p>
        </>
      )}
    </HomeSection>
  );
}
