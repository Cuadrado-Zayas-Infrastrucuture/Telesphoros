import { useEffect, useState } from 'react';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { LabOrderComposer } from '@/components/patients/LabOrderComposer';
import { LabOrderRow } from '@/components/patients/LabOrderRow';
import { LabResultIngestionPanel } from '@/components/patients/LabResultIngestionPanel';
import { Button } from '@/components/ui/Button';
import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { listLabOrders, type CreateLabOrderResponse, type LabOrderDto, type LabOrdersRead } from '@/lib/labOrders';
import { INGESTION_WORDS, LAB_ORDERS_WORDS } from '@/lib/labOrdersWords';

/**
 * Spec 058 Slices 1–2: clinician-only PGx lab orders section on `PatientPage`. Reads tenant-scoped orders via `GET /api/v1/lab-orders`,
 * renders compact SLA/gene rows with expandable receipts, and offers `LabOrderComposer` and `LabResultIngestionPanel` only when `canWrite`
 * is true (withheld under `B-D3` identity-unknown hold).
 */
export function PatientLabOrdersSection({ patientId, canWrite }: { patientId: string; canWrite: boolean }) {
  const { apiFetch } = useAuth();
  const [read, setRead] = useState<LabOrdersRead | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [ingestionOpen, setIngestionOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    listLabOrders(apiFetch, patientId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setRead(result);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted || caught instanceof SessionEndedError) return;
        setFailed(true);
      });
    return () => controller.abort();
  }, [apiFetch, patientId, attempt]);

  const handleCreated = (response: CreateLabOrderResponse) => {
    setRead((current) => {
      if (!current || current.kind !== 'loaded') return { kind: 'loaded', orders: [response.order] };
      const existing: LabOrderDto[] = current.orders.filter((o) => o.id !== response.order.id);
      return { kind: 'loaded', orders: [response.order, ...existing] };
    });
  };

  return (
    <section aria-labelledby="patient-lab-orders-heading" className="flex flex-col gap-4 border-t border-border pt-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id="patient-lab-orders-heading" className="text-lg font-semibold">
            {LAB_ORDERS_WORDS.heading}
          </h2>
          <p className="text-sm text-muted-foreground">{LAB_ORDERS_WORDS.syntheticBanner}</p>
        </div>
        {canWrite && read?.kind === 'loaded' && (
          <div className="flex flex-wrap items-center gap-2">
            {!composerOpen && (
              <Button type="button" size="sm" variant="outline" onClick={() => setComposerOpen(true)}>
                {LAB_ORDERS_WORDS.newOrder}
              </Button>
            )}
            {!ingestionOpen && (
              <Button type="button" size="sm" variant="outline" onClick={() => setIngestionOpen(true)}>
                {INGESTION_WORDS.openWorkbench}
              </Button>
            )}
          </div>
        )}
      </div>

      {canWrite && composerOpen && <LabOrderComposer patientId={patientId} onCreated={handleCreated} onClose={() => setComposerOpen(false)} />}
      {canWrite && ingestionOpen && <LabResultIngestionPanel onIngested={() => setAttempt((n) => n + 1)} onClose={() => setIngestionOpen(false)} />}

      {failed ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-destructive">
            {LAB_ORDERS_WORDS.failed}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setFailed(false);
              setRead(null);
              setAttempt((n) => n + 1);
            }}
          >
            {LAB_ORDERS_WORDS.retry}
          </Button>
        </div>
      ) : read === null ? (
        <div className="text-sm">
          <ContentSkeleton label={LAB_ORDERS_WORDS.loading} variant="line" />
        </div>
      ) : read.kind === 'unavailable' ? (
        <p className="text-sm text-muted-foreground">{LAB_ORDERS_WORDS.unavailable}</p>
      ) : read.orders.length === 0 ? (
        <p className="text-sm">{LAB_ORDERS_WORDS.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {read.orders.map((order) => (
            <LabOrderRow key={order.id} order={order} />
          ))}
        </ul>
      )}
    </section>
  );
}
