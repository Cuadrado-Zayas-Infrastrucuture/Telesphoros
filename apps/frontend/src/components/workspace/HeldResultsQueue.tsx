import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { OutcomeBadge } from '@/components/OutcomeBadge';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { HELD_QUEUE_PAGE_SIZE, holdLine, readHeldResultsPage, type HeldQueuePage } from '@/lib/heldResults';

/**
 * The clinic's held results as a queue, like the follow-ups inbox: one line per report with anything on hold, oldest first, with a filter
 * by hold reason. The filter names the hold's own fixed message and covers the page read; a reason with no rows on this page says so.
 * Each row opens where the held result is, the patient's results.
 */
export function HeldResultsQueue() {
  const { apiFetch } = useAuth();
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState('all');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; queue: HeldQueuePage | null; failed: boolean } | null>(null);
  const key = `${page}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    readHeldResultsPage(apiFetch, page, controller.signal).then(
      (queue) => {
        if (!controller.signal.aborted) setResult({ key, queue, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key, queue: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, page, attempt, key]);
  const current = result?.key === key ? result : null;
  const queue = current?.queue;
  const rows = queue?.state === 'listed' ? queue.rows : [];
  const reasons = [...new Set(rows.flatMap((row) => row.holds.map((hold) => hold.message)))];
  const visible = reason === 'all' ? rows : rows.filter((row) => row.holds.some((hold) => hold.message === reason));
  const filtered = reason !== 'all';
  function select(next: string) {
    setPage(1);
    setReason(next);
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Reports with held results, oldest first. A held result shows no guidance yet. Each line says why.</p>
      {current?.failed ? (
        <>
          <p role="alert">Held results could not be loaded.</p>
          <Button variant="outline" className="self-start" onClick={() => setAttempt((value) => value + 1)}>
            Retry held results
          </Button>
        </>
      ) : !queue ? (
        <ContentSkeleton label="Loading held results…" variant="notice" />
      ) : queue.state === 'off' ? (
        <p className="text-muted-foreground">Held results cannot be shown in this environment. This does not mean no results are held.</p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Hold reason
            <select
              className="min-h-control w-full rounded-md border border-input bg-background px-3 text-foreground"
              value={reason}
              onChange={(event) => select(event.target.value)}
            >
              <option value="all">All reasons</option>
              {reasons.map((message) => (
                <option key={message} value={message}>
                  {message}
                </option>
              ))}
            </select>
          </label>
          {filtered && (
            <Button variant="ghost" className="self-start" onClick={() => select('all')}>
              Clear filter
            </Button>
          )}
          <p>
            {queue.total} {queue.total === 1 ? 'report' : 'reports'} with held results in all.
          </p>
          {visible.length === 0 ? (
            <p role="status">{filtered ? 'No held results with this reason on this page. Try another reason or clear the filter.' : 'No results are held.'}</p>
          ) : (
            <ul className="divide-y divide-border">
              {visible.map((row) => (
                <li key={row.evaluationId} className="flex flex-col items-start gap-1 py-3">
                  <Link
                    className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 wrap-anywhere hover:underline"
                    to={`/patients/${row.patientId}#patient-results`}
                    aria-label={`Open held result for ${row.label ?? row.patientId}`}
                  >
                    <span className={row.label ? 'slashed-zero' : 'font-mono text-xs'}>{row.label ?? row.patientId}</span>
                  </Link>
                  <OutcomeBadge outcome="held" />
                  {row.holds.map((hold) => (
                    <p key={hold.message} className="text-sm text-muted-foreground">
                      {`${holdLine(hold)} ${hold.action ?? ''}`.trim()}
                    </p>
                  ))}
                  <p className="text-xs text-muted-foreground">Held since {new Date(row.createdAt).toLocaleDateString()}</p>
                </li>
              ))}
            </ul>
          )}
          {(page > 1 || page * HELD_QUEUE_PAGE_SIZE < queue.total) && (
            <div className="flex gap-2">
              <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button variant="outline" disabled={page * HELD_QUEUE_PAGE_SIZE >= queue.total} onClick={() => setPage(page + 1)}>
                More held results
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
