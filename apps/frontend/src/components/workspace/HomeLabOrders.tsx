import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { listLabOrdersQueue, type LabOrderDto } from '@/lib/labOrders';

const SHOWN_LIMIT = 5;

const OPEN_STATUSES = new Set(['draft', 'submitted', 'specimen-received', 'in-progress']);

function derivedSlaStatus(order: LabOrderDto): 'breached' | 'at-risk' | 'on-track' {
  if (order.slaStatus === 'breached' || order.tatBreachedAt) return 'breached';
  if (order.slaStatus === 'at-risk') return 'at-risk';
  if (order.elapsedHours !== null && order.elapsedHours >= order.slaTargetHours) return 'breached';
  if (order.elapsedHours !== null && order.elapsedHours >= order.slaTargetHours * 0.75) return 'at-risk';
  return 'on-track';
}

const SLA_RANK: Record<'breached' | 'at-risk' | 'on-track', number> = {
  breached: 0,
  'at-risk': 1,
  'on-track': 2,
};

function describeTurnaround(order: LabOrderDto): string {
  const status = derivedSlaStatus(order);
  const label = status === 'breached' ? 'Breached' : status === 'at-risk' ? 'At risk' : 'On track';
  const remaining = order.slaRemainingHours ?? (order.elapsedHours !== null ? Math.round((order.slaTargetHours - order.elapsedHours) * 100) / 100 : null);
  const timing =
    remaining === null
      ? `${order.slaTargetHours}h target`
      : remaining < 0
        ? `${Math.abs(remaining)}h past ${order.slaTargetHours}h target`
        : `${remaining}h left of ${order.slaTargetHours}h target`;
  return `${order.tatTier} · ${label} · ${timing}`;
}

export function HomeLabOrders() {
  const { apiFetch } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; orders: LabOrderDto[] | null; unavailable: boolean; failed: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listLabOrdersQueue(apiFetch, 25, controller.signal).then(
      (read) => {
        if (controller.signal.aborted) return;
        if (read.kind === 'unavailable') setResult({ attempt, orders: null, unavailable: true, failed: false });
        else setResult({ attempt, orders: read.orders, unavailable: false, failed: false });
      },
      () => {
        if (!controller.signal.aborted) setResult({ attempt, orders: null, unavailable: false, failed: true });
      },
    );
    return () => controller.abort();
  }, [apiFetch, attempt]);

  const current = result?.attempt === attempt ? result : null;
  const openOrders = (current?.orders ?? [])
    .filter((o) => OPEN_STATUSES.has(o.status))
    .sort((a, b) => SLA_RANK[derivedSlaStatus(a)] - SLA_RANK[derivedSlaStatus(b)] || b.createdAt.localeCompare(a.createdAt));
  const shown = openOrders.slice(0, SHOWN_LIMIT);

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
      ) : !current ? (
        <p className="text-muted-foreground">Loading lab turnaround queue…</p>
      ) : current.unavailable ? (
        <p className="text-muted-foreground">Lab turnaround queue is not available in this environment.</p>
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground">No open lab orders awaiting results.</p>
      ) : (
        <>
          <ul className="divide-y divide-divider">
            {shown.map((order) => (
              <li key={order.id} className="flex flex-col py-1">
                <Link
                  className="inline-flex min-h-control items-center font-medium underline-offset-2 wrap-anywhere hover:underline"
                  to={`/patients/${order.patientId}#patient-lab-orders-heading`}
                >
                  <span className="slashed-zero">
                    {order.orderNumber} — {order.panelDisplay}
                  </span>
                </Link>
                <p className="text-muted-foreground">{describeTurnaround(order)}</p>
              </li>
            ))}
          </ul>
          {openOrders.length > shown.length && <p className="text-muted-foreground">{openOrders.length} open lab orders in all. Open a patient to review full receipts.</p>}
        </>
      )}
    </section>
  );
}
