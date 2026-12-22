import { TAT_TIER_HOURS, type LabOrderRecord, type LabOrderSlaStatus, type OpenLabOrderGroup } from './lab-orders.schemas';

/** An order is at risk from this share of its target time. */
export const AT_RISK_SHARE = 0.75;

export interface Turnaround {
  slaTargetHours: number;
  /** Hours since the order was submitted, rounded to 0.01, or null when a stored time cannot be read. */
  elapsedHours: number | null;
  slaStatus: LabOrderSlaStatus;
}

/**
 * Where an order stands against its turnaround target. `PostgresLabOrdersRepository.listOpenOrders` groups by the same rule in SQL, the
 * rounding included; `test/lab-orders-open.e2e-spec.ts` holds the two together at each boundary.
 */
export function turnaroundOf(record: LabOrderRecord, nowMs: number): Turnaround {
  const slaTargetHours = TAT_TIER_HOURS[record.tatTier];
  const startMs = record.submittedAt ? Date.parse(record.submittedAt) : Date.parse(record.createdAt);
  const endMs = record.resultedAt ? Date.parse(record.resultedAt) : nowMs;
  const elapsedHours = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, Math.round(((endMs - startMs) / 3_600_000) * 100) / 100) : null;

  let slaStatus: LabOrderSlaStatus;
  const isLate = record.tatBreachedAt !== null || (elapsedHours !== null && elapsedHours >= slaTargetHours);
  if (record.status === 'resulted') {
    slaStatus = isLate ? 'breached' : 'met';
  } else if (record.status === 'cancelled' || record.status === 'failed') {
    slaStatus = 'closed';
  } else if (isLate) {
    slaStatus = 'breached';
  } else if (elapsedHours !== null && elapsedHours >= slaTargetHours * AT_RISK_SHARE) {
    slaStatus = 'at-risk';
  } else {
    slaStatus = 'on-track';
  }
  return { slaTargetHours, elapsedHours, slaStatus };
}

/** The group of an open order (spec 066 section 8.1). */
export function openGroupOf(record: LabOrderRecord, nowMs: number): OpenLabOrderGroup {
  if (record.status === 'failed') return 'attention';
  if (record.status === 'draft') return 'notSubmitted';
  const { slaStatus } = turnaroundOf(record, nowMs);
  return slaStatus === 'breached' || slaStatus === 'at-risk' ? 'lateOrAtRisk' : 'onTrack';
}

/** When the order's result is due: its submission, or its creation before that, plus its tier's hours. */
export function deadlineMsOf(record: LabOrderRecord): number {
  return Date.parse(record.submittedAt ?? record.createdAt) + TAT_TIER_HOURS[record.tatTier] * 3_600_000;
}
