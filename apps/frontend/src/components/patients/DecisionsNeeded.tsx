import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { drugPresentation, type EvaluationSummaryDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { currentDecisionEntry, decisionStanding, readDecisionHistory } from '@/lib/clinicianDecisions';
import { showResults } from '@/components/patients/GenomicDecisionControl';

type Needed = { resultId: string; drug: string };

/**
 * The results on this page a new decision can be recorded on and none is recorded on yet, each linking straight to its
 * decision form (`?result=`, the link the profile's "Record a decision" already uses). A result whose history cannot be read
 * is left out rather than listed as undecided: the queue never claims a decision is missing on a read it did not get.
 * Nothing renders while the histories are being read, or when none is needed.
 */
export function DecisionsNeeded({
  patientId,
  evaluations,
  decisions,
}: {
  patientId: string;
  evaluations: readonly EvaluationSummaryDto[];
  /** False in the synthetic staging, where decisions are not switched on. */
  decisions: boolean;
}) {
  const { apiFetch } = useAuth();
  const [needed, setNeeded] = useState<Needed[] | null>(null);
  useEffect(() => {
    if (!decisions) return;
    const controller = new AbortController();
    let cancelled = false;
    (async () => {
      const candidates = evaluations.flatMap((evaluation) =>
        evaluation.results.filter((result) => decisionStanding(evaluation, result).open).map((result) => ({ evaluation, result })),
      );
      const undecided = (
        await Promise.all(
          candidates.map(async ({ evaluation, result }) => {
            try {
              const history = await readDecisionHistory(apiFetch, result.id, evaluation.id, patientId, controller.signal);
              if (currentDecisionEntry(history) !== null) return null;
              // The decision panel's own condition for offering a new decision: its basis must be the active one.
              if (!(history.basis.length === 1 && history.basis[0] === 'active')) return null;
              return { resultId: result.id, drug: result.drug };
            } catch {
              return null;
            }
          }),
        )
      ).filter((item): item is Needed => item !== null);
      if (!cancelled) setNeeded(undecided);
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiFetch, patientId, evaluations, decisions]);
  if (!decisions || !needed || needed.length === 0) return null;
  return (
    <section aria-label="Decisions needed" className="rounded-lg border border-border bg-panel p-4">
      <h3 className="font-medium">Decisions needed</h3>
      <p className="text-sm text-muted-foreground">Results with no decision recorded yet.</p>
      <ul className="mt-1 flex flex-col">
        {needed.map((item) => (
          <li key={item.resultId}>
            <Link
              className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 hover:underline"
              to={{ search: `?result=${encodeURIComponent(item.resultId)}` }}
              onClick={showResults}
            >
              Record a decision on {drugPresentation({ name: item.drug }).displayName}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
