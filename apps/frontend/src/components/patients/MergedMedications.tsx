import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronUp, Info, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { readGroupMedications } from '@/lib/patientMedications';
import { MEDICATIONS_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';
import { MedicationValues } from './MedicationValues';

export function MergedMedications({ patientId }: { patientId: string }) {
  const { apiFetch } = useAuth();
  const words = useWords(MEDICATIONS_WORDS);
  const [group, setGroup] = useState<Awaited<ReturnType<typeof readGroupMedications>> | 'failed'>();
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const run = new AbortController();
    void readGroupMedications(apiFetch, patientId, run.signal)
      .then((value) => {
        if (!run.signal.aborted) setGroup(value);
      })
      .catch(() => {
        if (!run.signal.aborted) setGroup('failed');
      });
    return () => run.abort();
  }, [apiFetch, patientId, attempt]);
  // The message and retry button stack on a phone. Keep the same space on initial read and retry.
  const statusRow = 'flex min-h-28 flex-wrap items-center justify-between gap-2 rounded-lg border border-divider bg-panel px-3 py-1 text-sm sm:min-h-14';
  if (!group)
    return (
      <div role="status" className={statusRow}>
        <span>
          {words.mergedHeading} · {words.loading}
        </span>
        <Skeleton className="h-12 w-40" />
      </div>
    );
  const refresh = () => {
    setGroup(undefined);
    setExpanded(false);
    setAttempt((n) => n + 1);
  };
  if (group === 'failed')
    return (
      <div className={statusRow}>
        <p role="alert" className="text-warning">
          {words.mergedFailed}
        </p>
        <Button variant="outline" onClick={refresh}>
          {words.reload}
        </Button>
      </div>
    );
  const rows = group.items.filter((item) => item.patientId !== patientId);
  if (!rows.length)
    return (
      <div className={statusRow}>
        <span className="tabular-nums">{words.mergedHeading} (0)</span>
        <Button variant="ghost" size="sm" aria-label={`${words.refresh}: ${words.mergedHeading}`} title={words.refresh} onClick={refresh}>
          <RefreshCw aria-hidden="true" className="size-4" />
        </Button>
      </div>
    );
  return (
    <section aria-label={words.mergedHeading} className="rounded-xl border border-divider bg-panel px-3 py-2 sm:px-4">
      <div className="flex items-center justify-between gap-x-2">
        <h2 className="font-semibold">
          {words.mergedHeading} ({rows.length})
        </h2>
        <Button size="sm" variant="ghost" aria-label={words.refresh} title={words.refresh} onClick={refresh}>
          <RefreshCw aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <p className="my-1 flex items-start gap-2 rounded-lg bg-surface px-3 py-2 text-sm">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
        {words.mergedHint}
      </p>
      <ul className="divide-y divide-divider">
        {(expanded ? rows : rows.slice(0, 3)).map((row) => (
          <li key={row.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <MedicationValues value={row} compact />
            </div>
            <Link
              className="inline-flex min-h-control max-w-2/5 items-center gap-1 text-sm font-medium wrap-anywhere text-primary hover:underline"
              to={`/patients/${row.patientId}#medications-heading`}
            >
              {words.mergedOwner(group.labels.get(row.patientId)!)}
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > 3 && (
        <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? words.mergedLess : words.mergedAll(String(rows.length))}
          {expanded ? <ChevronUp aria-hidden="true" className="size-4" /> : <ChevronDown aria-hidden="true" className="size-4" />}
        </Button>
      )}
    </section>
  );
}
