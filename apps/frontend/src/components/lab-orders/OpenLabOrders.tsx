import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { LabOrderDetail } from '@/components/lab-orders/LabOrderDetail';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { labelOf } from '@/lib/heldResults';
import { OPEN_LAB_ORDER_GROUPS, openLabOrderGroup, readOpenLabOrders, type OpenLabOrdersRead } from '@/lib/labOrders';
import { LAB_ORDER_STATUS_LABELS, labOrderTiming, OPEN_LAB_ORDER_GROUP_LABELS } from '@/lib/labOrdersWords';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;

type Loaded = { read: OpenLabOrdersRead; labels: ReadonlyMap<string, string | null> };

/**
 * The open lab orders in the server's groups and order, with its counts (spec 066 section 8.1), and the chosen order beside them. Below the
 * desktop width the list and the order are separate views, and focus follows from one to the other. The filter, the page and the chosen order
 * are page state, never in the address (CW-13).
 */
export function OpenLabOrders() {
  const { apiFetch } = useAuth();
  const wide = useMediaQuery('(min-width: 64rem)', true);
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [result, setResult] = useState<{ key: string; loaded: Loaded | null } | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  // Where focus goes once the next view is drawn: only after a press, never on a first load.
  const focusNext = useRef<'detail' | { row: string } | null>(null);
  const key = `${mine}:${page}:${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    const load = async (): Promise<Loaded> => {
      const read = await readOpenLabOrders(apiFetch, { limit: PAGE_SIZE, offset: page * PAGE_SIZE, mine }, controller.signal);
      const patients = read.state === 'listed' ? [...new Set(read.orders.map((order) => order.patientId))] : [];
      return { read, labels: new Map(await Promise.all(patients.map(async (id) => [id, await labelOf(apiFetch, id, controller.signal)] as const))) };
    };
    load().then(
      (loaded) => {
        if (!controller.signal.aborted) setResult({ key, loaded });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key, loaded: null });
      },
    );
    return () => controller.abort();
  }, [apiFetch, mine, page, key]);
  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    if (target === 'detail') detailHeading.current?.focus();
    else rows.current.get(target.row)?.focus();
  });
  const current = result?.key === key ? result : null;
  const read = current?.loaded?.read;
  const labels = current?.loaded?.labels;
  const orders = read?.state === 'listed' ? read.orders : [];
  const picked = orders.find((order) => order.id === chosen) ?? null;
  // Side by side there is always an order to show; on a small screen the list comes first.
  const open = picked ?? (wide ? (orders[0] ?? null) : null);
  function move(next: { mine?: boolean; page?: number }) {
    setMine(next.mine ?? mine);
    setPage(next.page ?? 0);
    setChosen(null);
  }
  function choose(id: string) {
    if (!wide) focusNext.current = 'detail';
    setChosen(id);
  }
  function backToList(id: string) {
    focusNext.current = { row: id };
    setChosen(null);
  }
  if (!wide && open)
    return (
      <div className="flex flex-col gap-3">
        <Button variant="ghost" className="self-start" onClick={() => backToList(open.id)}>
          All lab orders
        </Button>
        <LabOrderDetail order={open} label={labels?.get(open.patientId) ?? null} headingRef={detailHeading} />
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {[
          { label: 'All', value: false },
          { label: 'Ordered by you', value: true },
        ].map((choice) => (
          <Button key={choice.label} variant={mine === choice.value ? 'default' : 'outline'} aria-pressed={mine === choice.value} onClick={() => move({ mine: choice.value })}>
            {choice.label}
          </Button>
        ))}
      </div>
      {current && !current.loaded ? (
        <>
          <p role="alert">Lab orders could not be loaded.</p>
          <Button variant="outline" className="self-start" onClick={() => setAttempt((value) => value + 1)}>
            Retry lab orders
          </Button>
        </>
      ) : !read ? (
        <ContentSkeleton label="Loading lab orders…" variant="list" />
      ) : read.state === 'off' ? (
        <p className="text-muted-foreground">Lab orders are switched off in this environment. This does not mean no orders are open.</p>
      ) : read.total === 0 ? (
        <p role="status">{mine ? 'You have no open lab orders. Choose All to see the rest of your organization’s.' : 'No open lab orders.'}</p>
      ) : (
        <div className={cn('grid gap-6', wide && 'grid-cols-2')}>
          <div className="flex min-w-0 flex-col gap-4">
            <p role="status" className="text-sm text-muted-foreground">
              {orders.length === 0
                ? `No orders are left on this page. ${read.total} open in all.`
                : `${page * PAGE_SIZE + 1} to ${page * PAGE_SIZE + orders.length} of ${read.total} open lab ${read.total === 1 ? 'order' : 'orders'}. Hours are measured against each order’s own target. They do not indicate clinical urgency.`}
            </p>
            {OPEN_LAB_ORDER_GROUPS.map((group) => ({ group, members: orders.filter((order) => openLabOrderGroup(order) === group) }))
              .filter(({ members }) => members.length > 0)
              .map(({ group, members }) => (
                <section key={group} aria-labelledby={`lab-orders-${group}`} className="flex flex-col gap-1">
                  <h2 id={`lab-orders-${group}`} className="text-sm font-semibold">
                    {OPEN_LAB_ORDER_GROUP_LABELS[group]} ({read.counts[group]})
                  </h2>
                  <ul className="divide-y divide-divider">
                    {members.map((order) => {
                      const label = labels?.get(order.patientId) ?? null;
                      return (
                        <li key={order.id}>
                          <button
                            type="button"
                            ref={(element) => {
                              if (element) rows.current.set(order.id, element);
                              else rows.current.delete(order.id);
                            }}
                            aria-current={wide && open?.id === order.id ? 'true' : undefined}
                            onClick={() => choose(order.id)}
                            className={cn(
                              'flex min-h-control w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-md px-3 py-2 text-left text-sm hover:bg-muted',
                              wide && open?.id === order.id && 'bg-muted',
                            )}
                          >
                            <span className="flex min-w-0 flex-col">
                              <span className={label ? 'font-medium wrap-anywhere slashed-zero' : 'font-mono text-xs wrap-anywhere'}>{label ?? order.patientId}</span>{' '}
                              <span className="text-xs wrap-anywhere text-muted-foreground">
                                {LAB_ORDER_STATUS_LABELS[order.status]}, {order.orderNumber}
                              </span>
                            </span>{' '}
                            <span className={group === 'lateOrAtRisk' ? 'font-medium text-warning' : 'text-muted-foreground'}>{labOrderTiming(order)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            {(page > 0 || (page + 1) * PAGE_SIZE < read.total) && (
              <div className="flex gap-2">
                <Button variant="outline" disabled={page === 0} onClick={() => move({ page: page - 1 })}>
                  Previous
                </Button>
                <Button variant="outline" disabled={(page + 1) * PAGE_SIZE >= read.total} onClick={() => move({ page: page + 1 })}>
                  More lab orders
                </Button>
              </div>
            )}
          </div>
          {wide && open && <LabOrderDetail order={open} label={labels?.get(open.patientId) ?? null} />}
        </div>
      )}
    </div>
  );
}
