import type { LabOrderDto } from '@/lib/labOrders';

// The lab-orders list as the API answers it (spec 066 section 8.1), over a fixed set of invented orders. It keeps the property the open list
// exists for: without `open=true` the answer is the newest orders of any status, up to `limit`.

const uuid = (prefix: string, index: number) => `${prefix}-0000-4000-8000-${String(index).padStart(12, '0')}`;

export function labOrder(index: number, over: Partial<LabOrderDto> = {}): LabOrderDto {
  return {
    id: uuid('77777777', index),
    tenantId: 'tenant-1',
    patientId: uuid('cccccccc', index),
    createdBy: 'person-1',
    orderNumber: `ORD-SYN-${index}`,
    fillerOrderNumber: null,
    channel: 'fhir-r4',
    status: 'submitted',
    panelCode: 'SYN-PANEL',
    panelDisplay: 'Synthetic panel',
    targetGenes: ['CYP2C19'],
    specimenType: 'saliva',
    priority: 'routine',
    tatTier: 'rapid-24h',
    consentRecordId: 'syn-consent',
    assayManifestId: null,
    outboundPayloadSha256: 'a'.repeat(64),
    submittedAt: '2026-11-01T00:00:00.000Z',
    resultedAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    linkedReportId: null,
    tatBreachedAt: null,
    slaTargetHours: 24,
    elapsedHours: 6,
    slaRemainingHours: 18,
    slaStatus: 'on-track',
    synthetic: true,
    clinicalUse: 'not-approved',
    actionable: false,
    ...over,
  };
}

const GROUPS = ['attention', 'lateOrAtRisk', 'onTrack', 'notSubmitted'] as const;
const CLOSED = ['resulted', 'cancelled'];
const groupOf = (order: LabOrderDto): (typeof GROUPS)[number] =>
  order.status === 'failed'
    ? 'attention'
    : order.status === 'draft'
      ? 'notSubmitted'
      : order.slaStatus === 'breached' || order.slaStatus === 'at-risk'
        ? 'lateOrAtRisk'
        : 'onTrack';

/** Answers `GET /api/v1/lab-orders`. Within a group the orders keep the order they were given in. `me` is the signed-in person. */
export function labOrdersServer(orders: readonly LabOrderDto[], me = 'person-1') {
  return (url: URL): Response => {
    const limit = Number(url.searchParams.get('limit') ?? 25);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const mine = orders.filter((order) => url.searchParams.get('mine') !== 'true' || order.createdBy === me);
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.searchParams.get('open') !== 'true') return answer({ data: [...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(offset, offset + limit) });
    const open = mine.filter((order) => !CLOSED.includes(order.status));
    const grouped = GROUPS.map((group) => open.filter((order) => groupOf(order) === group));
    return answer({
      data: grouped.flat().slice(offset, offset + limit),
      meta: { total: open.length, limit, offset, counts: Object.fromEntries(GROUPS.map((group, i) => [group, grouped[i]!.length])) },
    });
  };
}
