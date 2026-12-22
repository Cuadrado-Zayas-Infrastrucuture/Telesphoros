import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { openLabOrderGroup, readOpenLabOrders, type OpenLabOrdersRead } from '@/lib/labOrders';
import { labOrderPatientPath } from '@/lib/labOrderPatientPath';
import { labOrderTiming, OPEN_LAB_ORDER_GROUP_LABELS } from '@/lib/labOrdersWords';

/** How many open orders Home lists; the rest are counted, and `/lab-orders` lists them all. */
const SHOWN = 5;

/**
 * The worklist's open lab orders (spec 066 S1): the first few in the server's order, with the server's total (WL-4). The groups, the lateness and
 * the order are the server's; nothing is worked out from a partial page here.
 */
export function HomeLabOrders() {
  const { apiFetch, roles } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; read: OpenLabOrdersRead | null; failed: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    readOpenLabOrders(apiFetch, { limit: SHOWN }, controller.signal).then(
      (read) => {
        if (!controller.signal.aborted) setResult({ attempt, read, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ attempt, read: null, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, attempt]);
  const current = result?.attempt === attempt ? result : null;
  const read = current?.read;
  return (
    <section aria-label="Lab turnaround queue" className="flex w-full flex-col gap-2 text-sm">
      <h2 className="font-medium">Lab turnaround queue</h2>
      {current?.failed ? (
        <>
          <p>Lab turnaround queue could not be loaded.</p>
          <Button variant="outline" size="sm" className="self-start" onClick={() => setAttempt((value) => value + 1)}>
            Retry lab orders
          </Button>
        </>
      ) : !read ? (
        <p className="text-muted-foreground">Loading lab turnaround queue…</p>
      ) : read.state === 'off' ? (
        <p className="text-muted-foreground">Lab orders are switched off in this environment. This does not mean no orders are open.</p>
      ) : read.total === 0 ? (
        <p className="text-muted-foreground">No open lab orders awaiting results.</p>
      ) : (
        <>
          <ul className="divide-y divide-divider">
            {read.orders.map((order) => (
              <li key={order.id} className="flex flex-col py-1">
                <Link
                  className="inline-flex min-h-control items-center font-medium underline-offset-2 wrap-anywhere hover:underline"
                  to={labOrderPatientPath(order.patientId, roles)}
                >
                  <span className="slashed-zero">
                    {order.orderNumber} — {order.panelDisplay}
                  </span>
                </Link>
                <p className="text-muted-foreground">{[OPEN_LAB_ORDER_GROUP_LABELS[openLabOrderGroup(order)!], labOrderTiming(order)].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            {read.total} open lab {read.total === 1 ? 'order' : 'orders'} in all.
          </p>
          <Link className="inline-flex min-h-control items-center self-start font-medium text-primary underline-offset-2 hover:underline" to="/lab-orders">
            View all lab orders
          </Link>
        </>
      )}
    </section>
  );
}
