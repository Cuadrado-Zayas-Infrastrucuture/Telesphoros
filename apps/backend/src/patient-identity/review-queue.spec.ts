import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSyntheticPgxPackage, type StructuredPreview } from '@telesphoros/shared-types';
import { ROLES_KEY } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import { UNLOCKED_BY_SYNTHETIC_ASSESSMENT } from '../lab-reports/pipeline-switch';
import type { PatientRecord, ReportRecord } from '../storage/records';
import type {
  StoredFindingReview,
  StoredSourceResolution,
  StoredStructuredRevision,
  StructuredRevisionsRepository,
  StructuredSnapshot,
} from '../storage/structured-revisions.repository';
import type { LinkState } from './link-state';
import { PatientLinkService } from './patient-link.service';
import { ReviewQueueController } from './review-queue.controller';
import { REVIEW_QUEUE_SCAN_LIMIT, ReviewQueueService } from './review-queue.service';
import { StructuredRecordsService } from './structured-records.service';

// The review queues (workflow item #4, spec 04): what is waiting for a reviewer, oldest first, and the per-report states they reuse.
const TENANT = '11111111-1111-4111-8111-111111111111';
const PATIENT = '22222222-2222-4222-8222-222222222222';
const REV1 = '33333333-3333-4333-8333-333333333331';
const uuid = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const reviewer = (sub: string): Principal => ({ sub, tenantId: TENANT, roles: ['reviewer'] });

const report = (id: string, over: Partial<ReportRecord> = {}): ReportRecord => ({
  id,
  tenantId: TENANT,
  createdBy: 'creator-1',
  patientId: PATIENT,
  type: 'structured',
  filename: 'report.json',
  sizeBytes: 100,
  status: 'received',
  storageKey: 'reports/t/r/file.json',
  contentType: 'application/json',
  sha256: 'a'.repeat(64),
  objectVersion: 'v1',
  uploadedAt: '2026-12-01T00:00:00.000Z',
  uploadRequestedBy: 'requester-1',
  uploadedBy: 'uploader-1',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});
const patient = (over: Partial<PatientRecord> = {}): PatientRecord => ({
  id: PATIENT,
  tenantId: TENANT,
  createdBy: 'creator-1',
  label: 'SYN-001',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

type FindingState = { status: 'awaiting-review' | 'in-progress' | 'attention'; total: number; unreviewed: number; held: number } | null;
const setup = () => {
  const linkStates = new Map<string, LinkState>();
  const findingStates = new Map<string, FindingState>();
  const patientsById = new Map<string, PatientRecord | undefined>();
  let rows: ReportRecord[] = [];
  const reportsList = jest.fn(async (_tenant: string, { offset, limit }: { offset: number; limit: number }) => ({ items: rows.slice(offset, offset + limit), total: rows.length }));
  const linksState = jest.fn(async (_principal: Principal, r: ReportRecord) => linkStates.get(r.id) ?? { state: 'unverified', decision: null, stale: false });
  const patientsFind = jest.fn(async (_tenant: string, id: string) => patientsById.get(id));
  const recordsState = jest.fn(async (_tenant: string, r: ReportRecord) => findingStates.get(r.id) ?? null);
  const service = new ReviewQueueService(
    { list: reportsList } as never,
    { findById: patientsFind } as never,
    { linkStateFor: linksState } as never,
    { queueFindingState: recordsState } as never,
  );
  return {
    service,
    reportsList,
    linksState,
    recordsState,
    linkStates,
    findingStates,
    patientsById,
    setRows: (r: ReportRecord[]) => {
      rows = r;
    },
  };
};

describe('ReviewQueueService.listPatientLinks', () => {
  it('lists only undecided reports, oldest first, with the patient label and the stale flag', async () => {
    const s = setup();
    const r1 = report(uuid(1), { createdAt: '2026-12-01T00:00:00.000Z' });
    const r2 = report(uuid(2), { createdAt: '2026-12-02T00:00:00.000Z' });
    const r3 = report(uuid(3), { createdAt: '2026-12-03T00:00:00.000Z' });
    const r4 = report(uuid(4), { createdAt: '2026-12-04T00:00:00.000Z' });
    const r5 = report(uuid(5), { type: 'lab-pdf', filename: 'report.pdf', contentType: 'application/pdf', createdAt: '2026-12-05T00:00:00.000Z' });
    const r6 = report(uuid(6), { uploadedAt: null, sha256: null, objectVersion: null, createdAt: '2026-12-06T00:00:00.000Z' });
    s.setRows([r1, r2, r3, r4, r5, r6]);
    s.linkStates.set(r2.id, { state: 'verified', decision: null, stale: false });
    s.linkStates.set(r3.id, { state: 'rejected', decision: null, stale: false });
    s.linkStates.set(r4.id, { state: 'unverified', decision: null, stale: true });
    s.patientsById.set(PATIENT, patient());
    const page = await s.service.listPatientLinks(reviewer('syn-reviewer'), { page: 1, pageSize: 20 });
    expect(page).toEqual({
      data: [
        { reportId: r1.id, patientId: PATIENT, patientLabel: 'SYN-001', uploadedAt: '2026-12-01T00:00:00.000Z', linkState: 'unverified', staleDecision: false, canDecide: true },
        { reportId: r4.id, patientId: PATIENT, patientLabel: 'SYN-001', uploadedAt: '2026-12-01T00:00:00.000Z', linkState: 'unverified', staleDecision: true, canDecide: true },
      ],
      meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
    });
    // A lab-pdf report and one with no file never reach the link read: the staging review path cannot decide them.
    expect(s.linksState.mock.calls.map((c) => (c[1] as ReportRecord).id)).toEqual([r1.id, r2.id, r3.id, r4.id]);
  });

  it('a rejected link leaves the queue until a new file arrives (D-5: a rejection is decided, not waiting)', async () => {
    // D-5 itself is the capture rule — a rejected capture leaves the queue awaiting a new upload — and this slice builds no capture
    // queue (D-1). The link queue applies the same shape: a decision about the file the report holds now is decided and leaves.
    const s = setup();
    const rejected = report(uuid(1));
    const stale = report(uuid(2));
    s.setRows([rejected, stale]);
    s.linkStates.set(rejected.id, { state: 'rejected', decision: null, stale: false });
    s.linkStates.set(stale.id, { state: 'unverified', decision: null, stale: true });
    s.patientsById.set(PATIENT, patient());
    const page = await s.service.listPatientLinks(reviewer('syn-reviewer'), { page: 1, pageSize: 20 });
    expect(page.data.map((r) => r.reportId)).toEqual([stale.id]);
  });

  it('marks the reviewer’s own reports as waiting for another reviewer (D-6), and still lists them', async () => {
    const s = setup();
    s.setRows([report(uuid(1)), report(uuid(2))]);
    s.patientsById.set(PATIENT, patient());
    const asUploader = await s.service.listPatientLinks(reviewer('uploader-1'), { page: 1, pageSize: 20 });
    expect(asUploader.data).toHaveLength(2);
    expect(asUploader.data.map((r) => r.canDecide)).toEqual([false, false]);
    const asCreator = await s.service.listPatientLinks(reviewer('creator-1'), { page: 1, pageSize: 20 });
    expect(asCreator.data.map((r) => r.canDecide)).toEqual([false, false]);
    const asOther = await s.service.listPatientLinks(reviewer('syn-reviewer'), { page: 1, pageSize: 20 });
    expect(asOther.data.map((r) => r.canDecide)).toEqual([true, true]);
  });

  it('skips a report whose patient is gone or merged into another', async () => {
    const s = setup();
    const gone = report(uuid(1), { patientId: '33333333-3333-4333-8333-333333333333' });
    const merged = report(uuid(2), { patientId: '44444444-4444-4444-8444-444444444444' });
    const kept = report(uuid(3));
    s.setRows([gone, merged, kept]);
    s.patientsById.set('44444444-4444-4444-8444-444444444444', patient({ id: '44444444-4444-4444-8444-444444444444', mergedInto: PATIENT }));
    s.patientsById.set(PATIENT, patient());
    const page = await s.service.listPatientLinks(reviewer('syn-reviewer'), { page: 1, pageSize: 20 });
    expect(page.data.map((r) => r.reportId)).toEqual([kept.id]);
    expect(page.meta.total).toBe(1);
  });

  it('paginates the waiting rows', async () => {
    const s = setup();
    s.setRows([1, 2, 3, 4, 5].map((n) => report(uuid(n))));
    s.patientsById.set(PATIENT, patient());
    const page = await s.service.listPatientLinks(reviewer('syn-reviewer'), { page: 2, pageSize: 2 });
    expect(page.data.map((r) => r.reportId)).toEqual([uuid(3), uuid(4)]);
    expect(page.meta).toEqual({ page: 2, pageSize: 2, total: 5, totalPages: 3 });
  });

  it('never examines more than REVIEW_QUEUE_SCAN_LIMIT reports', async () => {
    const s = setup();
    s.setRows(Array.from({ length: 600 }, (_v, i) => report(`report-${i + 1}`)));
    s.patientsById.set(PATIENT, patient());
    const page = await s.service.listPatientLinks(reviewer('syn-reviewer'), { page: 1, pageSize: 20 });
    expect(s.linksState).toHaveBeenCalledTimes(REVIEW_QUEUE_SCAN_LIMIT);
    expect(s.reportsList).toHaveBeenCalledTimes(Math.ceil(REVIEW_QUEUE_SCAN_LIMIT / 50));
    expect(s.reportsList.mock.calls.at(-1)?.[1]).toEqual({ offset: 450, limit: 50 });
    expect(page.meta.total).toBe(REVIEW_QUEUE_SCAN_LIMIT);
    expect(page.data).toHaveLength(20);
  });
});

describe('ReviewQueueService.listFindings', () => {
  it('lists only reports whose stored revision still needs review, with its counts', async () => {
    const s = setup();
    const r1 = report(uuid(1));
    const r2 = report(uuid(2));
    const r3 = report(uuid(3));
    const r4 = report(uuid(4));
    const r5 = report(uuid(5), { type: 'lab-pdf', filename: 'report.pdf', contentType: 'application/pdf' });
    s.setRows([r1, r2, r3, r4, r5]);
    s.findingStates.set(r1.id, { status: 'awaiting-review', total: 3, unreviewed: 3, held: 0 });
    s.findingStates.set(r2.id, { status: 'in-progress', total: 3, unreviewed: 1, held: 1 });
    s.findingStates.set(r3.id, { status: 'attention', total: 2, unreviewed: 0, held: 1 });
    s.findingStates.set(r4.id, null);
    s.patientsById.set(PATIENT, patient());
    const page = await s.service.listFindings(reviewer('syn-reviewer'), { page: 1, pageSize: 20 });
    expect(page).toEqual({
      data: [
        {
          reportId: r1.id,
          patientId: PATIENT,
          patientLabel: 'SYN-001',
          uploadedAt: '2026-12-01T00:00:00.000Z',
          reviewStatus: 'awaiting-review',
          totalFindings: 3,
          unreviewedFindings: 3,
          heldFindings: 0,
          canDecide: true,
        },
        {
          reportId: r2.id,
          patientId: PATIENT,
          patientLabel: 'SYN-001',
          uploadedAt: '2026-12-01T00:00:00.000Z',
          reviewStatus: 'in-progress',
          totalFindings: 3,
          unreviewedFindings: 1,
          heldFindings: 1,
          canDecide: true,
        },
        {
          reportId: r3.id,
          patientId: PATIENT,
          patientLabel: 'SYN-001',
          uploadedAt: '2026-12-01T00:00:00.000Z',
          reviewStatus: 'attention',
          totalFindings: 2,
          unreviewedFindings: 0,
          heldFindings: 1,
          canDecide: true,
        },
      ],
      meta: { page: 1, pageSize: 20, total: 3, totalPages: 1 },
    });
    expect(s.recordsState.mock.calls.map((c) => (c[1] as ReportRecord).id)).toEqual([r1.id, r2.id, r3.id, r4.id]);
  });
});

describe('PatientLinkService.linkStateFor', () => {
  const current = (decision: string, over: Record<string, unknown> = {}) => ({
    id: 'dec-1',
    tenantId: TENANT,
    seq: '1',
    createdBy: 'syn-reviewer',
    createdAt: '2026-12-01T00:00:00.000Z',
    decision,
    reportSha256: 'a'.repeat(64),
    objectVersion: 'v1',
    patientId: PATIENT,
    ...over,
  });
  const stateFor = (newest: Record<string, unknown> | undefined) => {
    const ledger = { latestPatientDecision: jest.fn(async () => newest) };
    const service = new PatientLinkService({} as never, {} as never, { IDENTIFIER_DIGEST_KEY: '0'.repeat(62) + '02' } as never, ledger as never);
    return service.linkStateFor(reviewer('syn-reviewer'), report(uuid(1)));
  };

  it('is unverified with no decision, verified for a current one, and unverified-and-stale for one about an earlier file', async () => {
    await expect(stateFor(undefined)).resolves.toEqual({ state: 'unverified', decision: null, stale: false });
    const verified = current('verified');
    await expect(stateFor(verified)).resolves.toEqual({ state: 'verified', decision: verified, stale: false });
    const stale = current('verified', { reportSha256: 'b'.repeat(64) });
    await expect(stateFor(stale)).resolves.toEqual({ state: 'unverified', decision: stale, stale: true });
    const rejected = current('rejected');
    await expect(stateFor(rejected)).resolves.toEqual({ state: 'rejected', decision: rejected, stale: false });
  });
});

describe('StructuredRecordsService.queueFindingState', () => {
  const REPO = resolve(__dirname, '../../../..');
  type SyntheticPgxLabReport = StructuredPreview['laboratoryReport'];
  const base: SyntheticPgxLabReport = parseSyntheticPgxPackage(readFileSync(resolve(REPO, 'data/fixtures/pgx-contracts/resolved/package.json'), 'utf8')).report;
  const findingA = base.findings[0]!;
  const finding = (over: Record<string, unknown> = {}) => ({ ...findingA, ...over }) as SyntheticPgxLabReport['findings'][number];
  const withFindings = (findings: SyntheticPgxLabReport['findings'], over: Record<string, unknown> = {}): SyntheticPgxLabReport => {
    if (base.assay.state !== 'provided') throw new Error('The S1 fixture is expected to carry its assay manifest.');
    const manifest = base.assay.manifest;
    const targets = findings.map((f) => ({
      id: f.targetId,
      gene: f.gene,
      variantClasses: ['sequence', 'copy-number', 'activity'] as const,
      alleles: ['*A', '*B'],
      limitations: ['Invented target.'],
    }));
    return { ...base, assay: { state: 'provided', manifest: { ...manifest, targets } }, findings, ...over } as unknown as SyntheticPgxLabReport;
  };
  const revision = (labReport: SyntheticPgxLabReport, over: Partial<StoredStructuredRevision> = {}): StoredStructuredRevision => ({
    id: REV1,
    reportId: 'rep-1',
    patientId: PATIENT,
    sha256: 'a'.repeat(64),
    objectVersion: 'v1',
    patientLinkDecisionId: 'dec-1',
    createdAt: '2026-11-03T00:00:00.000Z',
    laboratoryReport: labReport,
    currentBinding: true,
    ...over,
  });
  const review = (revisionId: string, findingId: string, decision: StoredFindingReview['decision'] = 'accepted-as-evidence'): StoredFindingReview => ({
    id: `rv-${revisionId}-${findingId}`,
    revisionId,
    findingId,
    decision,
    reasonCode: { 'accepted-as-evidence': 'matches-source', rejected: 'does-not-match-source', held: 'needs-clarification' }[decision],
    createdAt: '2026-11-03T00:00:01.000Z',
  });
  const snapshot = (revisions: StoredStructuredRevision[], reviews: StoredFindingReview[] = [], resolutions: StoredSourceResolution[] = []): StructuredSnapshot => ({
    revisions,
    reviews,
    resolutions,
  });
  const stateFor = (snap: StructuredSnapshot | Error) => {
    const readForReport = jest.fn(async () => {
      if (snap instanceof Error) throw snap;
      return snap;
    });
    const service = new StructuredRecordsService({} as never, { readForReport } as unknown as StructuredRevisionsRepository);
    return service.queueFindingState(TENANT, report('rep-1'));
  };

  it('returns awaiting-review with counts for a stored revision no one has reviewed', async () => {
    await expect(stateFor(snapshot([revision(withFindings([finding()]))]))).resolves.toEqual({ status: 'awaiting-review', total: 1, unreviewed: 1, held: 0 });
  });

  it('returns attention when the only finding is held, and null once every finding is accepted', async () => {
    await expect(stateFor(snapshot([revision(withFindings([finding()]))], [review(REV1, findingA.id, 'held')]))).resolves.toEqual({
      status: 'attention',
      total: 1,
      unreviewed: 0,
      held: 1,
    });
    await expect(stateFor(snapshot([revision(withFindings([finding()]))], [review(REV1, findingA.id)]))).resolves.toBeNull();
  });

  it('returns null when no revision is stored for the report', async () => {
    await expect(stateFor(snapshot([]))).resolves.toBeNull();
  });

  it('returns null when the revision is no longer bound to the current file', async () => {
    await expect(stateFor(snapshot([revision(withFindings([finding()]), { currentBinding: false })]))).resolves.toBeNull();
  });

  it('leaves no row, instead of failing the queue, when the source changed', async () => {
    await expect(stateFor(AppException.conflict('The source or patient changed. Reopen the report.'))).resolves.toBeNull();
  });
});

describe('ReviewQueueController', () => {
  it('is reviewer-only and opened by the synthetic-assessment switch', () => {
    expect(Reflect.getMetadata(UNLOCKED_BY_SYNTHETIC_ASSESSMENT, ReviewQueueController)).toBe(true);
    expect(Reflect.getMetadata(ROLES_KEY, ReviewQueueController.prototype.patientLinks)).toEqual(['reviewer']);
    expect(Reflect.getMetadata(ROLES_KEY, ReviewQueueController.prototype.findings)).toEqual(['reviewer']);
  });

  it('returns the queues its service lists', async () => {
    const page = { data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } };
    const controller = new ReviewQueueController({ listPatientLinks: async () => page, listFindings: async () => page } as unknown as ReviewQueueService);
    await expect(controller.patientLinks(reviewer('syn-reviewer'), { page: 1, pageSize: 20 })).resolves.toEqual(page);
    await expect(controller.findings(reviewer('syn-reviewer'), { page: 1, pageSize: 20 })).resolves.toEqual(page);
  });
});
