import { Injectable } from '@nestjs/common';
import { buildMeta, type Paginated, type PaginationQuery, type ReviewQueueFindingRow, type ReviewQueuePatientLinkRow } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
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
  ) {}

  /** Reports whose link is undecided for the file they hold now: no decision, or a decision about an earlier file (stale). */
  async listPatientLinks(principal: Principal, { page, pageSize }: PaginationQuery): Promise<Paginated<ReviewQueuePatientLinkRow>> {
    const rows = await this.scan(principal, async (report) => {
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
    return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: buildMeta(page, pageSize, rows.length) };
  }

  /** Reports with a stored structured revision whose findings still need review (awaiting-review, in-progress or attention). */
  async listFindings(principal: Principal, { page, pageSize }: PaginationQuery): Promise<Paginated<ReviewQueueFindingRow>> {
    const rows = await this.scan(principal, async (report) => {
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
    return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: buildMeta(page, pageSize, rows.length) };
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
