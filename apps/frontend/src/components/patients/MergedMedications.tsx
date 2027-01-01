import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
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
  if (!group) return null;
  const refresh = () => {
    setGroup(undefined);
    setExpanded(false);
    setAttempt((n) => n + 1);
  };
  if (group === 'failed')
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <p role="alert">{words.mergedFailed}</p>
        <Button variant="outline" onClick={refresh}>
          {words.reload}
        </Button>
      </div>
    );
  const rows = group.items.filter((item) => item.patientId !== patientId);
  if (!rows.length) return null;
  return (
    <section aria-label={words.mergedHeading} className="rounded-lg border border-divider bg-panel px-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="font-semibold">
          {words.mergedHeading} ({rows.length})
        </h2>
        <Button size="sm" variant="ghost" onClick={refresh}>
          {words.refresh}
        </Button>
      </div>
      <p className="mb-2 text-sm text-muted-foreground">{words.mergedHint}</p>
      <ul className="divide-y divide-divider">
        {(expanded ? rows : rows.slice(0, 3)).map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-x-3 py-2">
            <div className="min-w-0 flex-1 basis-64">
              <MedicationValues value={row} compact />
            </div>
            <Link className="inline-flex min-h-control items-center text-sm font-medium wrap-anywhere text-primary underline" to={`/patients/${row.patientId}#medications-heading`}>
              {words.mergedOwner(group.labels.get(row.patientId)!)}
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > 3 && (
        <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? words.mergedLess : words.mergedAll(String(rows.length))}
        </Button>
      )}
    </section>
  );
}
