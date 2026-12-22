import type { Ref } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { when } from '@/lib/formatWhen';
import { labOrderPatientPath } from '@/lib/labOrderPatientPath';
import type { LabOrderDto } from '@/lib/labOrders';
import { LAB_ORDER_STATUS_LABELS, labOrderTiming, PRIORITY_LABELS, SPECIMEN_LABELS } from '@/lib/labOrdersWords';

/** One open order: what was ordered, where it stands, and the way to its patient. It changes nothing (spec 066 S1). */
export function LabOrderDetail({ order, label, headingRef }: { order: LabOrderDto; label: string | null; headingRef?: Ref<HTMLHeadingElement> }) {
  const { roles } = useAuth();
  const timing = labOrderTiming(order);
  const facts: [term: string, value: string][] = [
    ['Status', LAB_ORDER_STATUS_LABELS[order.status]],
    ...(timing === null ? [] : ([['Turnaround', `${timing}, target ${order.slaTargetHours} hours`]] as [string, string][])),
    ['Order', order.orderNumber],
    ['Panel', order.panelDisplay],
    ['Genes', order.targetGenes.join(', ')],
    ['Specimen', SPECIMEN_LABELS[order.specimenType]],
    ['Priority', PRIORITY_LABELS[order.priority]],
    order.submittedAt === null ? ['Created', when(order.createdAt)] : ['Submitted', when(order.submittedAt)],
  ];
  return (
    <section aria-label="Lab order" className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      <h2 ref={headingRef} tabIndex={-1} className={label ? 'text-lg font-semibold wrap-anywhere slashed-zero' : 'font-mono text-sm font-semibold wrap-anywhere'}>
        {label ?? order.patientId}
      </h2>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        {facts.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="wrap-anywhere sm:col-span-2">{value}</dd>
          </div>
        ))}
      </dl>
      <Button asChild className="self-start">
        <Link to={labOrderPatientPath(order.patientId, roles)}>Open patient</Link>
      </Button>
    </section>
  );
}
