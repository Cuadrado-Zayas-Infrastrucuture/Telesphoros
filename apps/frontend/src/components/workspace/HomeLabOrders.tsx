import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { HomeFailure } from '@/components/workspace/HomeFailure';
import { HomeRow } from '@/components/workspace/HomeRow';
import { FlaskConical } from 'lucide-react';
import { HomeLoading } from './HomeLoading';
import { HomeSection } from '@/components/workspace/HomeSection';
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
  const orders = read?.state === 'listed' ? read.orders : [];
  return (
    <HomeSection icon={FlaskConical} name="Lab orders" quiet={orders.length === 0}>
      {current?.failed ? (
        <HomeFailure retry="Retry lab orders" onRetry={() => setAttempt((value) => value + 1)}>
          Lab orders could not be loaded.
        </HomeFailure>
      ) : !read ? (
        <HomeLoading label="Loading lab orders…" />
      ) : read.state === 'off' ? (
        <p className="text-muted-foreground">Lab orders are switched off in this environment. This does not mean no orders are open.</p>
      ) : read.total === 0 ? (
        <p className="text-muted-foreground">No open lab orders awaiting results.</p>
      ) : (
        <>
          <ul className="patient-reveal divide-y divide-divider">
            {orders.map((order) => (
              <HomeRow
                key={order.id}
                to={labOrderPatientPath(order.patientId, roles)}
                who={order.orderNumber}
                what={order.panelDisplay}
                detail={[OPEN_LAB_ORDER_GROUP_LABELS[openLabOrderGroup(order)!], labOrderTiming(order)].filter(Boolean).join(' · ')}
              />
            ))}
          </ul>
          {read.total > orders.length && (
            <Link className="inline-flex min-h-control items-center self-start text-primary underline-offset-2 hover:underline" to="/lab-orders">
              View all {read.total} open lab orders
            </Link>
          )}
        </>
      )}
    </HomeSection>
  );
}
