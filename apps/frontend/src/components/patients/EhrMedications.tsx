import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ListChecks } from 'lucide-react';
import { onDate } from '@/lib/formatWhen';
import { Link } from 'react-router-dom';
import type { PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { Checkbox } from '@/components/ui/Checkbox';
import { SubmitError } from '@/lib/api';
import { checkedMedications, importOrders, reconciliation, type Intake } from '@/lib/ehrIntake';
import { EhrOrderName } from './EhrOrderName';
import { EhrOrderResults } from './EhrOrderResults';

type Review = Awaited<ReturnType<typeof reconciliation>>;

export function EhrMedications({ chart, source, version, linkId }: { chart: PatientDto; source: Intake; version: number; linkId: string }) {
  const { apiFetch } = useAuth();
  const [review, setReview] = useState<Review | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => {
    heading.current?.focus();
    const run = new AbortController();
    operation.current = run;
    void reconciliation(apiFetch, chart, source, version, run.signal)
      .then((value) => {
        if (!run.signal.aborted) setReview(value);
      })
      .catch(() => {
        if (!run.signal.aborted) setError('Cannot verify the identity, chart medications or drug list. Check the chart before retrying.');
      });
    return () => run.abort();
  }, [apiFetch, chart, source, version, attempt]);
  const pending = selected.filter((id) => !saved.includes(id));
  async function save() {
    const signal = operation.current?.signal;
    if (!review || !signal || signal.aborted || busy || !pending.length) return;
    setBusy(true);
    setError('');
    try {
      const rows = review.rows.filter((row) => pending.includes(row.requestId) && !row.reason && row.code);
      if (rows.length !== pending.length) throw new Error('Order selection changed');
      // Repeat an uncertain save with exactly the same selection and receipt key.
      const id = batchId ?? crypto.randomUUID();
      if (!batchId) {
        const current = await checkedMedications(apiFetch, chart, source, version, signal);
        if (signal.aborted) return;
        if (rows.some((row) => current.items.some((item) => item.rxcui === row.code))) throw new SubmitError('Chart changed', 409);
        setBatchId(id);
      }
      await importOrders(apiFetch, source, { patientId: chart.id, version, linkId }, review.listVersion, id, rows, signal);
      if (signal.aborted) return;
      setSaved(selected);
      setDone(true);
      heading.current?.focus();
    } catch (caught) {
      if (signal.aborted) return;
      if (caught instanceof SubmitError && caught.status === 409) {
        setBlocked(true);
        setError('The chart, medication list or source order changed. Reopen the record to review it again.');
      } else if (caught instanceof SubmitError && caught.status === 503) {
        setError('Medication recording is unavailable. Retry when recording resumes.');
      } else {
        setError('Unable to confirm the save. Retry the same selection or check the chart.');
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  const eligible = review?.rows.filter((row) => !row.reason) ?? [];
  const excluded = review?.rows.filter((row) => row.reason) ?? [];
  const canAdd = review && !done && !blocked && eligible.length > 0;
  return (
    <section className="flex flex-col gap-4 wrap-anywhere">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
          {done ? 'Import complete' : 'Review medications'}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <strong className="text-base font-semibold">
            {source.identity.givenName} {source.identity.familyName}
          </strong>
          <span className="text-muted-foreground">Born {onDate(source.identity.dateOfBirth)}</span>
          <span className="rounded-md border border-divider bg-surface px-2 py-0.5 font-medium">{chart.label}</span>
        </p>
      </div>
      {!review && !error && (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            Comparing orders with the chart…
          </p>
          <ContentSkeleton label="" variant="list" />
        </>
      )}
      {review && (
        <>
          {!review.rows.length ? (
            <p>No medication orders in this file.</p>
          ) : done ? (
            <EhrOrderResults rows={review.rows} saved={saved} done />
          ) : (
            <>
              {eligible.length ? (
                <div>
                  <div className="mb-2 flex items-center gap-2">
                    <ListChecks aria-hidden="true" className="size-5 text-primary" />
                    <h3 className="text-sm font-semibold">Confirm current use</h3>
                    <span className="ml-auto text-sm text-muted-foreground">
                      {eligible.length} {eligible.length === 1 ? 'order' : 'orders'}
                    </span>
                  </div>
                  <ul aria-label="Confirm current use" className="divide-y divide-divider rounded-xl border border-divider">
                    {eligible.map((row) => {
                      const checked = selected.includes(row.requestId);
                      return (
                        <li key={row.requestId}>
                          <label
                            className="review-choice flex min-h-control cursor-pointer items-center gap-3 rounded-lg border border-transparent p-3 hover:bg-surface has-checked:border-primary has-checked:bg-muted has-disabled:cursor-not-allowed"
                            htmlFor={row.requestId}
                          >
                            <Checkbox
                              id={row.requestId}
                              disabled={busy || !!batchId || blocked}
                              aria-label={`Taking ${row.verified}`}
                              checked={checked}
                              onChange={() => setSelected((prev) => (checked ? prev.filter((r) => r !== row.requestId) : [...prev, row.requestId]))}
                            />
                            <EhrOrderName row={row} />
                            <span className={`hidden text-sm font-semibold text-primary sm:inline ${checked ? '' : 'invisible'}`}>Taking now</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Confirm use with the patient. Selected ingredients are saved together as active, with the EHR source and your confirmation. Dose and schedule are excluded.
                  </p>
                </div>
              ) : (
                <p className="rounded-lg bg-surface p-3 text-sm font-medium">No orders can be added. Review the reasons below or open the patient chart.</p>
              )}
              {excluded.length > 0 && <EhrOrderResults rows={excluded} saved={saved} done={false} />}
            </>
          )}
          {review.current.length > 0 && (
            <details className="rounded-lg border border-divider bg-panel px-4 text-sm">
              <summary className="min-h-control cursor-pointer py-3 font-medium">Chart before import ({review.current.length})</summary>
              <ul className="divide-y divide-divider pb-2">
                {review.current.map((m) => (
                  <li key={m.entryId} className="flex justify-between gap-2 py-2">
                    <span>
                      {m.name}
                      {m.patientId !== chart.id && <span className="block text-muted-foreground">Merged chart {review.labels.get(m.patientId)}</span>}
                    </span>
                    <span>{m.status}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!done && eligible.length > 0 && (
            <p role="status" className="sr-only">
              {pending.length} selected
            </p>
          )}
          {done && (
            <p role="status" className="rounded-lg bg-success-surface p-3 text-sm font-medium text-success">
              {saved.length} added to chart
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {error && !review && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            setError('');
            setAttempt((n) => n + 1);
          }}
        >
          Retry comparison
        </Button>
      )}
      <div className="ehr-actions flex flex-wrap items-center justify-between gap-2 border-t border-divider bg-panel py-2">
        {!busy && (
          <Button asChild size="sm" variant={!review || canAdd ? 'outline' : 'default'}>
            <Link to={`/patients/${chart.id}`}>Open patient chart</Link>
          </Button>
        )}
        {canAdd && (
          <Button className="ml-auto" size="sm" disabled={!pending.length} pending={busy} pendingLabel="Adding…" onClick={() => void save()}>
            {batchId ? (
              'Retry import'
            ) : (
              <>
                <span>
                  Add selected <span className="sr-only">medications </span>({pending.length})
                </span>
                <ArrowRight aria-hidden="true" className="hidden size-4 sm:block" />
              </>
            )}
          </Button>
        )}
      </div>
    </section>
  );
}
