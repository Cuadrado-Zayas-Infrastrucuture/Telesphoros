import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PatientDto } from '@telesphoros/shared-types';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { SubmitError } from '@/lib/api';
import { checkedMedications, importOrders, reconciliation, type Intake } from '@/lib/ehrIntake';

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
  return (
    <section className="flex flex-col gap-4 wrap-anywhere">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
          {done ? 'Import complete' : 'Review medications'}
        </h2>
        <p className="mt-1 text-sm">
          {source.identity.givenName} {source.identity.familyName} / {source.identity.dateOfBirth} / {chart.label}
        </p>
      </div>
      {!review && !error && <p role="status">Comparing orders with the chart…</p>}
      {review && (
        <>
          {!done && (
            <p className="text-sm">
              Confirm current use with the patient. Selected ingredients are saved together as active, with the EHR source and your confirmation. Dose and schedule are excluded.
            </p>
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
          {review.rows.length === 0 ? (
            <p>No medication orders in this file.</p>
          ) : (
            <ul aria-label="EHR medication orders" className="divide-y divide-divider rounded-lg border border-divider bg-panel px-4">
              {review.rows.map((row) => {
                const added = saved.includes(row.requestId);
                const checked = selected.includes(row.requestId);
                return (
                  <li key={row.requestId} className="flex min-h-control flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3">
                    <div className="min-w-0 flex-1 basis-36">
                      <p className="font-semibold">{row.verified ?? row.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {row.verified && row.verified.toLowerCase() !== row.name.toLowerCase() && `EHR: ${row.name} / `} {row.status === 'active' ? 'Active order' : row.status}
                        {row.code && ` / RxNorm ${row.code}`}
                      </p>
                    </div>
                    {added ? (
                      <span className="text-sm font-semibold text-primary">Added</span>
                    ) : row.reason || done ? (
                      <span
                        className={
                          row.reason && row.reason !== 'Already in chart' && row.reason !== 'Not an active order' ? 'text-sm font-medium text-warning' : 'text-sm font-medium'
                        }
                      >
                        {row.reason ?? 'Skipped'}
                      </span>
                    ) : (
                      <label htmlFor={row.requestId} className="flex min-h-control cursor-pointer items-center gap-2 text-sm font-medium">
                        <Checkbox
                          id={row.requestId}
                          disabled={busy || !!batchId || blocked}
                          aria-label={`Taking ${row.verified}`}
                          checked={checked}
                          onChange={() => setSelected((prev) => (checked ? prev.filter((r) => r !== row.requestId) : [...prev, row.requestId]))}
                        />
                        Taking now
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p role="status" className="text-sm font-medium">
            {saved.length} added to chart{!done && ` / ${pending.length} selected`}
          </p>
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
      <div className="flex flex-wrap items-center gap-2">
        {review && !done && !blocked && (
          <Button disabled={!pending.length} pending={busy} pendingLabel="Adding…" onClick={() => void save()}>
            {batchId ? 'Retry import' : 'Add selected medications'}
          </Button>
        )}
        {!busy && (
          <Button asChild variant={done ? 'default' : 'outline'}>
            <Link to={`/patients/${chart.id}`}>Open patient chart</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
