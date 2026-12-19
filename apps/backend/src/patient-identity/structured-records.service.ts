import { Injectable } from '@nestjs/common';
import {
  type ReviewedFinding,
  type StructuredConflict,
  type StructuredFindingReviewCreate,
  type StructuredPreview,
  type StructuredRecordCreate,
  type StructuredRecordState,
  type StructuredReviewState,
  type StructuredSourceResolutionCreate,
} from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import type { ReportRecord } from '../storage/records';
import { StructuredRevisionsRepository, type StoredSourceResolution, type StoredStructuredRevision, type StructuredSnapshot } from '../storage/structured-revisions.repository';
import { StructuredPreviewService } from './structured-preview.service';
import { reconcileStructured } from './structured-reconciliation';

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const REOPEN = 'The stored evidence changed. Reopen the report.';
type Evaluation = ReturnType<StructuredRecordsService['evaluate']>;

@Injectable()
export class StructuredRecordsService {
  constructor(
    private readonly preview: StructuredPreviewService,
    private readonly records: StructuredRevisionsRepository,
  ) {}
  async get(principal: Principal, id: string) {
    return this.state(principal, await this.preview.get(principal, id));
  }
  async save(principal: Principal, id: string, body: StructuredRecordCreate) {
    const p = await this.preview.get(principal, id);
    if (
      body.patientId !== p.patientId ||
      body.sha256 !== p.source.sha256 ||
      body.objectVersion !== p.source.objectVersion ||
      body.sourcePatientReference !== p.laboratoryReport.patientId ||
      p.patientLink.state !== 'verified' ||
      body.patientLinkDecisionId !== p.patientLink.decision?.id
    )
      throw AppException.conflict('A current independent patient-link review and unchanged source are required.');
    const created = await this.records.save(principal.tenantId, principal.sub, p);
    return { created, state: await this.state(principal, p) };
  }
  /**
   * Record an independent decision about one stored finding. It says the stored finding does or does not match its source; it never changes
   * the finding's own uncertainty and never makes it actionable. Patient matching is a separate, earlier record that this never writes.
   */
  async review(principal: Principal, id: string, body: StructuredFindingReviewCreate) {
    const p = await this.preview.get(principal, id);
    if (
      body.patientId !== p.patientId ||
      body.sha256 !== p.source.sha256 ||
      body.objectVersion !== p.source.objectVersion ||
      p.patientLink.state !== 'verified' ||
      body.patientLinkDecisionId !== p.patientLink.decision?.id
    )
      throw AppException.conflict('A current independent patient-link review and unchanged source are required.');
    const created = await this.records.recordReview(principal.tenantId, principal.sub, p, body, (snapshot) => {
      const revision = snapshot.revisions.find((r) => r.id === body.revisionId && r.reportId === p.reportId);
      if (!revision || snapshot.revisions.some((r) => !r.currentBinding)) throw AppException.conflict(REOPEN);
      if (this.evaluate(principal.tenantId, p.patientId, snapshot).disposition(revision).state !== 'candidate-for-review')
        throw AppException.conflict('This revision is not open for findings review.');
      if (!revision.laboratoryReport.findings.some((f) => f.id === body.findingId)) throw AppException.conflict('That finding is not part of the stored revision.');
    });
    return { created, state: await this.state(principal, p) };
  }
  /**
   * Record an explicit choice between conflicting stored sources of one laboratory revision. Nothing is deleted or merged: a source that is
   * not chosen stays in history, marked not selected, and its findings are never read again.
   */
  async resolve(principal: Principal, id: string, body: StructuredSourceResolutionCreate) {
    const p = await this.preview.get(principal, id);
    if (body.patientId !== p.patientId) throw AppException.conflict(REOPEN);
    const created = await this.records.recordResolution(principal.tenantId, principal.sub, p, body, (snapshot) => {
      if (snapshot.revisions.some((r) => !r.currentBinding)) throw AppException.conflict(REOPEN);
      const conflict = this.evaluate(principal.tenantId, p.patientId, snapshot).conflicts.find(
        (c) => c.laboratoryId === body.laboratoryId && c.seriesId === body.seriesId && c.revision === body.revision,
      );
      if (!conflict || !sameSet(conflict.revisionIds, body.revisionIds)) throw AppException.conflict('The set of conflicting sources changed. Reopen the report.');
      if (!conflict.revisionIds.some((rid) => snapshot.revisions.find((r) => r.id === rid)?.reportId === p.reportId))
        throw AppException.conflict('Open the report of one of the conflicting sources to resolve it.');
    });
    return { created, state: await this.state(principal, p) };
  }

  /**
   * The finding-review queue's per-report state, derived by the same reconciliation and review-state rules the record read shows — never
   * re-derived here. Null when the report holds no stored revision, or its review state is not one the queue lists (complete, or a held /
   * superseded revision that is not reviewable). A snapshot that cannot be read because the source or patient changed (409) is not queueable
   * now, so it leaves no row instead of failing the queue; any other failure still fails the read.
   */
  async queueFindingState(
    tenantId: string,
    report: ReportRecord,
  ): Promise<{ status: 'awaiting-review' | 'in-progress' | 'attention'; total: number; unreviewed: number; held: number } | null> {
    if (!report.uploadedAt || !report.sha256 || !report.objectVersion) return null;
    let snapshot: StructuredSnapshot;
    try {
      snapshot = await this.records.readForReport(tenantId, { patientId: report.patientId, reportId: report.id, sha256: report.sha256, objectVersion: report.objectVersion });
    } catch (error) {
      if (error instanceof AppException && error.getStatus() === 409) return null;
      throw error;
    }
    const stored = snapshot.revisions.find((r) => r.reportId === report.id);
    if (!stored) return null;
    const evaluation = this.evaluate(tenantId, report.patientId, snapshot);
    const { state, reasons } = evaluation.disposition(stored);
    const review = this.reviewState(stored, state, reasons, this.conflictFor(stored, evaluation), snapshot);
    if (review.status !== 'awaiting-review' && review.status !== 'in-progress' && review.status !== 'attention') return null;
    return {
      status: review.status,
      total: review.findings.length,
      unreviewed: review.findings.filter((f) => f.decision === 'unreviewed').length,
      held: review.findings.filter((f) => f.decision === 'held').length,
    };
  }

  /**
   * When the newest structured revision of this report's laboratory series was stored, or null when the report has none. A correction is
   * stored as another report of the same series, so it counts here. The receipt queue reads this to tell an entered result from one that
   * arrived later. A snapshot that cannot be read because the source or patient changed (409) holds no stored revision for this report.
   */
  async lastStoredRevisionAt(tenantId: string, report: ReportRecord): Promise<string | null> {
    if (!report.uploadedAt || !report.sha256 || !report.objectVersion) return null;
    let snapshot: StructuredSnapshot;
    try {
      snapshot = await this.records.readForReport(tenantId, { patientId: report.patientId, reportId: report.id, sha256: report.sha256, objectVersion: report.objectVersion });
    } catch (error) {
      if (error instanceof AppException && error.getStatus() === 409) return null;
      throw error;
    }
    const seriesOf = (r: StoredStructuredRevision) => JSON.stringify([r.laboratoryReport.laboratoryId, r.laboratoryReport.seriesId]);
    const series = new Set(snapshot.revisions.filter((r) => r.reportId === report.id).map(seriesOf));
    const storedAt = snapshot.revisions.filter((r) => series.has(seriesOf(r))).map((r) => Date.parse(r.createdAt));
    return storedAt.length > 0 ? new Date(Math.max(...storedAt)).toISOString() : null;
  }

  /** Pure reconciliation of one patient's complete stored set: conflicts, the resolutions still current, and each source's disposition. */
  private evaluate(tenantId: string, patientId: string, snapshot: StructuredSnapshot) {
    return reconcileStructured(tenantId, patientId, snapshot);
  }

  private async state(principal: Principal, p: StructuredPreview): Promise<StructuredRecordState> {
    const snapshot = await this.records.read(principal.tenantId, p);
    const evaluation = this.evaluate(principal.tenantId, p.patientId, snapshot);
    const history = snapshot.revisions.map((r) => ({
      id: r.id,
      reportId: r.reportId,
      laboratoryId: r.laboratoryReport.laboratoryId,
      seriesId: r.laboratoryReport.seriesId,
      laboratoryReportId: r.laboratoryReport.id,
      revision: r.laboratoryReport.revision,
      status: r.laboratoryReport.status,
      createdAt: r.createdAt,
      findingIds: r.laboratoryReport.findings.map((f) => f.id),
      currentBinding: r.currentBinding,
      selection: evaluation.selected.has(r.id) ? ('selected' as const) : evaluation.notSelected.has(r.id) ? ('not-selected' as const) : null,
    }));
    const stored = snapshot.revisions.find((r) => r.reportId === p.reportId);
    const record = history.find((r) => r.reportId === p.reportId) ?? null;
    const base = {
      reportId: p.reportId,
      patientId: p.patientId,
      record,
      history,
      synthetic: true as const,
      clinicalUse: 'not-approved' as const,
      actionable: false as const,
      independentReviewRequired: true as const,
    };
    if (!stored || !record)
      return { ...base, state: 'not-recorded', reasons: [], review: { status: 'not-reviewable', findings: [], outstanding: [], evidenceOnly: true }, conflict: null };
    const { state, reasons } = evaluation.disposition(stored);
    const conflict = this.conflictFor(stored, evaluation);
    return { ...base, state, reasons, review: this.reviewState(stored, state, reasons, conflict, snapshot), conflict };
  }

  private conflictFor(r: StoredStructuredRevision, { conflicts }: Evaluation): StructuredConflict | null {
    const mine = conflicts.filter((c) => c.laboratoryId === r.laboratoryReport.laboratoryId && c.seriesId === r.laboratoryReport.seriesId);
    const c = mine.find((x) => x.revisionIds.includes(r.id)) ?? mine[0];
    if (!c) return null;
    const x: StoredSourceResolution | null = c.resolution;
    return {
      laboratoryId: c.laboratoryId,
      seriesId: c.seriesId,
      revision: c.revision,
      revisionIds: c.revisionIds,
      resolution: x ? { id: x.id, outcome: x.outcome, chosenRevisionId: x.chosenRevisionId, reasonCode: x.reasonCode, createdAt: x.createdAt } : null,
    };
  }

  private reviewState(
    r: StoredStructuredRevision,
    state: StructuredRecordState['state'],
    reasons: string[],
    conflict: StructuredConflict | null,
    snapshot: StructuredSnapshot,
  ): StructuredReviewState {
    const findings: ReviewedFinding[] = r.laboratoryReport.findings.map((f) => {
      const decided = snapshot.reviews.find((x) => x.revisionId === r.id && x.findingId === f.id);
      return {
        findingId: f.id,
        targetId: f.targetId ?? null,
        gene: f.gene ?? null,
        coverage: f.coverage ?? null,
        analyticalState: f.analyticalState ?? null,
        interpretationState: f.interpretationState ?? null,
        decision: decided?.decision ?? 'unreviewed',
        reasonCode: decided?.reasonCode ?? null,
        decidedAt: decided?.createdAt ?? null,
        actionable: false as const,
      };
    });
    const outstanding: StructuredReviewState['outstanding'] = [];
    if (state === 'held') {
      if (reasons.includes('source-or-review-changed')) outstanding.push('recheck-changed-binding');
      else {
        if (conflict && !conflict.resolution) outstanding.push('resolve-source-conflict');
        if (reasons.some((x) => x !== 'duplicate-revision-content') || conflict?.resolution) outstanding.push('await-new-source');
      }
    }
    if (state !== 'candidate-for-review') return { status: 'not-reviewable', findings, outstanding, evidenceOnly: true };
    const unreviewed = findings.filter((f) => f.decision === 'unreviewed').length;
    const held = findings.filter((f) => f.decision === 'held').length;
    if (unreviewed) outstanding.push('review-findings');
    if (held) outstanding.push('reopen-held-findings');
    const status = findings.length > 0 && unreviewed === findings.length ? 'awaiting-review' : unreviewed ? 'in-progress' : held ? 'attention' : 'complete';
    return { status, findings, outstanding, evidenceOnly: true };
  }
}
