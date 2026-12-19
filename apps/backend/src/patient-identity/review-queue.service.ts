import { Injectable } from '@nestjs/common';
import { buildMeta, type Paginated, type PaginationQuery, type ReviewQueueFindingRow, type ReviewQueuePatientLinkRow, type ReviewQueueReceiptRow } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { LabOrdersRepository } from '../lab-orders/lab-orders.repository';
import type { IngestionReceiptRecord } from '../lab-orders/lab-orders.schemas';
import { PatientsRepository } from '../storage/patients.repository';
import type { ReportRecord } from '../storage/records';
import { ReportsRepository } from '../storage/reports.repository';
import { PatientLinkService } from './patient-link.service';
import { StructuredRecordsService } from './structured-records.service';

/**
 * The production review surface's queues (workflow item #4, spec 04): what is waiting for a reviewer, oldest first, tenant-scoped.
 * Both queues cover only the synthetic-assessment review path (D-1): the capture section is an off state with no read behind it, so no
 * capture queue exists here. A rejected capture leaves the queue awaiting a new upload (D-5); there is no capture behaviour in this slice
 * to implement that on — the same shape holds for links below: a decision about the file the report holds now, verified or rejected, is
 * decided and leaves the queue, and only a new file makes the report undecided again.
 *
 * The scan is bounded: one queue read examines at most REVIEW_QUEUE_SCAN_LIMIT reports, oldest first, in fixed-size list calls. `total`
 * counts the waiting rows among the reports examined, so beyond the bound the queue is a window over the oldest reports, not the whole
 * tenant. Synthetic staging holds few reports; the bound is a safety valve against an unbounded per-report scan, not a page size.
 */
export const REVIEW_QUEUE_SCAN_LIMIT = 500;

/** One queue as a count and its oldest wait (workflow item #12). */
export interface ReviewQueueBucket {
  count: number;
  oldestAt: string | null;
}

export interface ReviewQueueCounts {
  patientLinks: ReviewQueueBucket;
  findings: ReviewQueueBucket;
  receiptsAwaitingEntry: ReviewQueueBucket;
}
const REVIEW_QUEUE_SCAN_PAGE = 50;

/** The same self-review exclusion the structured preview's `canReview` uses: none of the people who registered or uploaded the report may decide it. */
const canDecide = (principal: Principal, report: ReportRecord): boolean =>
  principal.roles.includes('reviewer') && ![report.createdBy, report.uploadRequestedBy, report.uploadedBy].includes(principal.sub);

@Injectable()
export class ReviewQueueService {
  constructor(
    private readonly reports: ReportsRepository,
    private readonly patients: PatientsRepository,
    private readonly links: PatientLinkService,
    private readonly records: StructuredRecordsService,
    private readonly labOrders: LabOrdersRepository,
  ) {}

  /** Reports whose link is undecided for the file they hold now: no decision, or a decision about an earlier file (stale). */
  async listPatientLinks(principal: Principal, { page, pageSize }: PaginationQuery): Promise<Paginated<ReviewQueuePatientLinkRow>> {
    const rows = await this.patientLinkRows(principal);
    return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: buildMeta(page, pageSize, rows.length) };
  }

  private async patientLinkRows(principal: Principal): Promise<ReviewQueuePatientLinkRow[]> {
    return this.scan(principal, async (report) => {
      if (report.type !== 'structured' || !report.uploadedAt || !report.sha256 || !report.objectVersion) return null;
      const link = await this.links.linkStateFor(principal, report);
      if (link.state !== 'unverified') return null;
      const patient = await this.patients.findById(principal.tenantId, report.patientId);
      if (!patient || patient.mergedInto) return null;
      return {
        reportId: report.id,
        patientId: report.patientId,
        patientLabel: patient.label,
        uploadedAt: report.uploadedAt,
        linkState: 'unverified' as const,
        staleDecision: link.stale,
        canDecide: canDecide(principal, report),
      };
    });
  }

  /**
   * Reports with a stored structured revision whose findings still need review (awaiting-review, in-progress or attention), plus
   * ingested receipts still awaiting structured entry. The two row kinds share one page, oldest first: a receipt row is not a finding
   * in review, it is the wait before findings exist.
   */
  async listFindings(principal: Principal, { page, pageSize }: PaginationQuery): Promise<Paginated<ReviewQueueFindingRow | ReviewQueueReceiptRow>> {
    const findings = await this.findingRows(principal);
    const receipts = await this.scanReceipts(principal);
    const rows = [...findings, ...receipts].sort((a, b) => {
      const at = (row: ReviewQueueFindingRow | ReviewQueueReceiptRow) => ('receiptId' in row ? row.receivedAt : row.uploadedAt);
      return at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0;
    });
    return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: buildMeta(page, pageSize, rows.length) };
  }

  /**
   * The queues as counts and oldest waits, for the operations overview (workflow item #12). The same scans the lists use,
   * narrowed here so no row — and no patient label — leaves this service for an administrator. Findings and receipts
   * awaiting structured entry are counted apart; together they are the findings queue's total.
   */
  async counts(principal: Principal): Promise<ReviewQueueCounts> {
    const [patientLinks, findings, receipts] = await Promise.all([this.patientLinkRows(principal), this.findingRows(principal), this.scanReceipts(principal)]);
    const bucket = (rows: readonly { at: string }[]) => ({
      count: rows.length,
      oldestAt: rows.length > 0 ? rows.map((row) => row.at).sort()[0]! : null,
    });
    return {
      patientLinks: bucket(patientLinks.map((row) => ({ at: row.uploadedAt }))),
      findings: bucket(findings.map((row) => ({ at: row.uploadedAt }))),
      receiptsAwaitingEntry: bucket(receipts.map((row) => ({ at: row.receivedAt }))),
    };
  }

  private async findingRows(principal: Principal): Promise<ReviewQueueFindingRow[]> {
    return this.scan(principal, async (report) => {
      if (report.type !== 'structured' || !report.uploadedAt || !report.sha256 || !report.objectVersion) return null;
      const state = await this.records.queueFindingState(principal.tenantId, report);
      if (!state) return null;
      const patient = await this.patients.findById(principal.tenantId, report.patientId);
      if (!patient || patient.mergedInto) return null;
      return {
        reportId: report.id,
        patientId: report.patientId,
        patientLabel: patient.label,
        uploadedAt: report.uploadedAt,
        reviewStatus: state.status,
        totalFindings: state.total,
        unreviewedFindings: state.unreviewed,
        heldFindings: state.held,
        canDecide: canDecide(principal, report),
      };
    });
  }

  /**
   * Ingested receipts still awaiting structured entry, oldest first. One row per distinct result: a re-ingest of the same payload is
   * the same result, so the newest receipt wins. A receipt leaves once a structured revision of the linked report's series is stored after
   * it arrived; a correction or a held result that arrives after that is listed until it is entered too. None whose patient is gone or
   * merged into another. A held receipt has no report shell, so its `reportId` is null and its hold reasons are
   * the row's state, verbatim.
   */
  private async scanReceipts(principal: Principal): Promise<ReviewQueueReceiptRow[]> {
    const latest = new Map<string, IngestionReceiptRecord>();
    const firstArrival = new Map<string, string>();
    const resultOf = (receipt: IngestionReceiptRecord) => `${receipt.rawPayloadSha256}:${receipt.status}`;
    let offset = 0;
    while (offset < REVIEW_QUEUE_SCAN_LIMIT) {
      const limit = Math.min(REVIEW_QUEUE_SCAN_PAGE, REVIEW_QUEUE_SCAN_LIMIT - offset);
      const items = await this.labOrders.listReceipts(principal.tenantId, { offset, limit });
      for (const receipt of items) {
        const prior = latest.get(receipt.rawPayloadSha256);
        if (!prior || receipt.receivedAt > prior.receivedAt) latest.set(receipt.rawPayloadSha256, receipt);
        const first = firstArrival.get(resultOf(receipt));
        if (first === undefined || receipt.receivedAt < first) firstArrival.set(resultOf(receipt), receipt.receivedAt);
      }
      offset += items.length;
      if (items.length < limit) break;
    }
    const rows: ReviewQueueReceiptRow[] = [];
    for (const receipt of [...latest.values()].sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : 0))) {
      if (!receipt.orderId) continue;
      const order = await this.labOrders.findOrderById(principal.tenantId, receipt.orderId);
      if (!order) continue;
      const patient = await this.patients.findById(principal.tenantId, order.patientId);
      if (!patient || patient.mergedInto) continue;
      if (order.linkedReportId) {
        const report = await this.reports.findById(principal.tenantId, order.linkedReportId);
        const storedAt = report ? await this.records.lastStoredRevisionAt(principal.tenantId, report) : null;
        if (storedAt !== null && Date.parse(firstArrival.get(resultOf(receipt)) ?? receipt.receivedAt) <= Date.parse(storedAt)) continue;
      }
      rows.push({
        receiptId: receipt.id,
        orderId: receipt.orderId,
        reportId: order.linkedReportId,
        patientId: order.patientId,
        patientLabel: patient.label,
        receivedAt: receipt.receivedAt,
        entryState: receipt.status,
        holdReasons: receipt.holdReasons.map((hold) => ({ code: hold.code, message: hold.message, ...(hold.path ? { path: hold.path } : {}) })),
        canDecide: false,
      });
    }
    return rows;
  }

  /**
   * The waiting rows among the oldest reports, in creation order. Only reports that pass the cheap checks (a structured file that is
   * uploaded) reach the per-report reads; a report whose patient is gone or merged into another leaves no row.
   */
  private async scan<T>(principal: Principal, include: (report: ReportRecord) => Promise<T | null>): Promise<T[]> {
    const rows: T[] = [];
    let offset = 0;
    while (offset < REVIEW_QUEUE_SCAN_LIMIT) {
      const { items, total } = await this.reports.list(principal.tenantId, { offset, limit: Math.min(REVIEW_QUEUE_SCAN_PAGE, REVIEW_QUEUE_SCAN_LIMIT - offset) }, {});
      for (const report of items) {
        const row = await include(report);
        if (row) rows.push(row);
      }
      offset += items.length;
      if (items.length === 0 || offset >= total) break;
    }
    return rows;
  }
}
