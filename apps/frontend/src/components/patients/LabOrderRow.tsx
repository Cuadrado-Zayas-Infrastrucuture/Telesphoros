import { useId, useState } from 'react';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { IngestionReceiptCard } from '@/components/patients/IngestionReceiptCard';
import { Button } from '@/components/ui/Button';
import { SubmitError } from '@/lib/api';
import { when } from '@/lib/formatWhen';
import { getLabOrder, type IngestionReceiptDto, type LabOrderDto, type LabOrderStatus } from '@/lib/labOrders';
import { INGESTION_WORDS, LAB_ORDER_CHANNEL_LABELS, LAB_ORDER_STATUS_LABELS, LAB_ORDERS_WORDS, PRIORITY_LABELS, SPECIMEN_LABELS } from '@/lib/labOrdersWords';

const STATUS_TONE: Readonly<Partial<Record<LabOrderStatus, string>>> = {
  resulted: 'text-success',
  failed: 'text-destructive',
  cancelled: 'text-muted-foreground',
  submitted: 'text-primary',
  'in-progress': 'text-primary',
};

/**
 * Spec 058 Slices 1–2: compact scannable row for one PGx lab order showing order number, status word, channel (`FHIR R4` / `HL7 v2`),
 * TAT SLA elapsed vs target hours, target pharmacogenes, outbound payload SHA-256 prefix, and on-demand expandable ingestion receipts.
 */
export function LabOrderRow({ order }: { order: LabOrderDto }) {
  const { apiFetch } = useAuth();
  const id = useId();
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<IngestionReceiptDto[] | null>(null);
  const slaOverdue = order.elapsedHours !== null && order.elapsedHours > order.slaTargetHours && order.status !== 'resulted' && order.status !== 'cancelled';

  const handleToggleReceipts = async () => {
    if (receiptsOpen) {
      setReceiptsOpen(false);
      return;
    }
    setReceiptsOpen(true);
    setLoadingReceipts(true);
    setReceiptsError(null);
    try {
      const response = await getLabOrder(apiFetch, order.id);
      setReceipts(response.receipts);
    } catch (caught: unknown) {
      if (caught instanceof SessionEndedError) return;
      setReceiptsError(caught instanceof SubmitError ? caught.message : INGESTION_WORDS.receiptsFailed);
    } finally {
      setLoadingReceipts(false);
    }
  };

  return (
    <li className="list-none">
      <article aria-labelledby={`${id}-number`} className="flex flex-col gap-2 rounded-lg border border-border bg-panel p-4 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`${id}-number`} className="font-mono text-sm font-semibold">
              {order.orderNumber}
            </h3>
            <span className="rounded border border-divider bg-surface px-2 py-0.5 text-xs font-medium text-muted-foreground">{LAB_ORDER_CHANNEL_LABELS[order.channel]}</span>
          </div>
          <span className={`font-semibold ${STATUS_TONE[order.status] ?? 'text-foreground'}`}>{LAB_ORDER_STATUS_LABELS[order.status]}</span>
        </div>

        <p className="font-medium text-foreground">
          {order.panelDisplay} <span className="text-xs text-muted-foreground">({order.panelCode})</span>
        </p>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            {SPECIMEN_LABELS[order.specimenType]} · {PRIORITY_LABELS[order.priority]}
          </span>
          <span className={slaOverdue ? 'font-semibold text-warning' : ''}>
            {order.elapsedHours !== null ? `${order.elapsedHours}h / ${order.slaTargetHours}h SLA` : `${order.slaTargetHours}h SLA`}
          </span>
          <span>Ordered {when(order.createdAt)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-medium text-muted-foreground">{LAB_ORDERS_WORDS.genesPrefix}</span>
          {order.targetGenes.map((gene) => (
            <span key={gene} className="rounded border border-divider bg-surface px-2 py-0.5 font-mono text-foreground">
              {gene}
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="font-mono text-xs text-muted-foreground">
            {LAB_ORDERS_WORDS.shaLabel} {order.outboundPayloadSha256.slice(0, 16)}…
          </p>
          <Button type="button" size="sm" variant="outline" aria-expanded={receiptsOpen} onClick={() => void handleToggleReceipts()}>
            {receiptsOpen ? INGESTION_WORDS.hideReceipts : INGESTION_WORDS.inspectReceipts}
          </Button>
        </div>

        {receiptsOpen && (
          <div className="flex flex-col gap-2 border-t border-divider pt-3">
            {loadingReceipts ? (
              <p className="text-xs text-muted-foreground">{INGESTION_WORDS.loadingReceipts}</p>
            ) : receiptsError ? (
              <p role="alert" className="text-xs text-destructive">
                {receiptsError}
              </p>
            ) : !receipts || receipts.length === 0 ? (
              <p className="text-xs text-muted-foreground">{INGESTION_WORDS.receiptsEmpty}</p>
            ) : (
              <>
                <p className="text-xs font-medium text-muted-foreground">
                  {receipts.length} {receipts.length === 1 ? 'ingestion receipt recorded' : 'ingestion receipts recorded'}
                </p>
                <div className="flex flex-col gap-2">
                  {receipts.map((receipt) => (
                    <IngestionReceiptCard key={receipt.id} receipt={receipt} />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </article>
    </li>
  );
}
