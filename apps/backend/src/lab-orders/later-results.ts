import { isDeepStrictEqual } from 'node:util';
import type { PgxCanonicalIngestionResult, PgxCanonicalIngestionResultV11, PgxHoldReason } from '@telesphoros/fhir-utils';
import type { IngestionReceiptRecord, LabOrderRecord } from './lab-orders.schemas';

export type CanonicalResult = PgxCanonicalIngestionResult | PgxCanonicalIngestionResultV11;

const CORRECTION_STATUSES = new Set(['amended', 'corrected']);
const ISO_DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const ISO_ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const HL7_TIME = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?(?:\.\d{1,4})?)?([+-]\d{2})?(\d{2})?$/;

/** A report time, with how exact it is: only two times of the same kind can be put in order. */
function readReportTime(text: string | null): { kind: 'date' | 'local' | 'zoned'; at: number } | null {
  if (text === null) return null;
  let kind: 'date' | 'local' | 'zoned';
  let iso: string;
  const hl7 = HL7_TIME.exec(text);
  if (ISO_DATE.test(text) && text.length !== 4) {
    [kind, iso] = ['date', text];
  } else if (ISO_ZONED.test(text)) {
    [kind, iso] = ['zoned', text];
  } else if (hl7) {
    const [, year, month, day, hour, minute, second = '00', zoneHour, zoneMinute = '00'] = hl7;
    kind = hour === undefined ? 'date' : zoneHour === undefined ? 'local' : 'zoned';
    iso = hour === undefined ? `${year}-${month}-${day}` : `${year}-${month}-${day}T${hour}:${minute}:${second}${zoneHour === undefined ? 'Z' : `${zoneHour}:${zoneMinute}`}`;
  } else {
    return null;
  }
  const at = Date.parse(iso);
  return Number.isFinite(at) ? { kind, at } : null;
}

/** Negative when `a` was issued first, positive when `b` was, 0 when at the same time, null when the two cannot be put in order. */
export function compareReportTimes(a: string | null, b: string | null): number | null {
  const [first, second] = [readReportTime(a), readReportTime(b)];
  return first && second && first.kind === second.kind ? first.at - second.at : null;
}

const asStored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** The same reading of the same file: everything but the time it was received. */
function isSameReading(a: CanonicalResult, b: CanonicalResult): boolean {
  const withoutReceipt = (result: CanonicalResult) => asStored({ ...result, provenance: { ...result.provenance, receivedAt: null } });
  return isDeepStrictEqual(withoutReceipt(a), withoutReceipt(b));
}

/** What the laboratory says about the patient, without the message's own ids, times and statuses. */
function reportedContent(result: CanonicalResult, withAssay: boolean): unknown {
  return asStored({
    findings: result.findings
      .map(({ gene, analyticalState, reportedCall, labPhenotype, labActivityScore, copyNumber, limitations }) => ({
        gene,
        analyticalState,
        reportedCall,
        labPhenotype,
        labActivityScore,
        copyNumber,
        limitations,
      }))
      .sort((a, b) => (a.gene < b.gene ? -1 : a.gene > b.gene ? 1 : 0)),
    limitations: result.assay.limitations,
    // A bound manifest fills these in, so they say the same thing only when both results are bound, or neither is.
    assay: withAssay ? [result.assay.method, result.assay.referenceAssembly, result.assay.nomenclatureVersion] : null,
    attachments: result.auditAttachments.map((attachment) => attachment.sha256).sort(),
  });
}

function isSameContent(a: CanonicalResult, b: CanonicalResult): boolean {
  const withAssay = a.schemaVersion === b.schemaVersion;
  return isDeepStrictEqual(reportedContent(a, withAssay), reportedContent(b, withAssay));
}

/** The accepted result the order stands on: the one issued last, or received last when the times do not say. Receipts come newest first. */
function currentResult(receipts: readonly IngestionReceiptRecord[]): CanonicalResult | null {
  let current: CanonicalResult | null = null;
  for (const { status, canonicalResult } of receipts) {
    if (status !== 'ready') continue;
    if (!current || (compareReportTimes(canonicalResult.provenance.issuedAt, current.provenance.issuedAt) ?? 0) > 0) current = canonicalResult;
  }
  return current;
}

function holdReasonFor(result: CanonicalResult, order: LabOrderRecord, current: CanonicalResult | null): PgxHoldReason | null {
  const hold = (message: string, path: string): PgxHoldReason => ({ code: 'unsupported-report-status', message, path });
  if (order.status === 'cancelled' || order.status === 'failed') return hold(`The order is ${order.status}. It takes no result.`, 'order.status');
  if (!current || isSameContent(result, current)) return null;

  const { reportStatus, issuedAt } = result.provenance;
  if (reportStatus === null || !CORRECTION_STATUSES.has(reportStatus)) {
    return hold('This order already has a different result, and this report is not marked as corrected or amended.', 'provenance.reportStatus');
  }
  const newer = compareReportTimes(issuedAt, current.provenance.issuedAt);
  if (newer === null) return hold('This correction cannot be put in order with the result the order already has: their report times differ in form.', 'provenance.issuedAt');
  if (newer < 0) return hold('This correction was issued before the result the order already has.', 'provenance.issuedAt');
  if (newer === 0 && CORRECTION_STATUSES.has(current.provenance.reportStatus ?? '')) {
    return hold('Two different corrections have the same report time, so neither can be called the newer one.', 'provenance.issuedAt');
  }
  return null;
}

/**
 * What one more message means for an order that may already have results: the receipt of an identical earlier one, or this result, held
 * when it cannot safely follow them. `receipts` are the order's, newest first.
 */
export function followEarlierResults(
  result: CanonicalResult,
  order: LabOrderRecord,
  receipts: readonly IngestionReceiptRecord[],
): { original: IngestionReceiptRecord } | { original: null; result: CanonicalResult } {
  const reason = result.status === 'ready' ? holdReasonFor(result, order, currentResult(receipts)) : null;
  const followed: CanonicalResult = reason ? { ...result, status: 'held', holdReasons: [...result.holdReasons, reason] } : result;
  const original = receipts.findLast(
    (receipt) =>
      receipt.rawPayloadSha256 === result.provenance.rawPayloadSha256 && (isSameReading(receipt.canonicalResult, result) || isSameReading(receipt.canonicalResult, followed)),
  );
  return original ? { original } : { original: null, result: followed };
}
