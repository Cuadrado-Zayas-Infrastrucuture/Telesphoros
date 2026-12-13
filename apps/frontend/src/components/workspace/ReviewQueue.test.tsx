import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewQueueReceiptRow } from '@telesphoros/shared-types';
import { ReviewQueue } from '@/components/workspace/ReviewQueue';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['reviewer'] as string[] }));
vi.mock('@/auth/AuthProvider', async (original) => ({ ...(await original<typeof import('@/auth/AuthProvider')>()), useAuth: () => auth }));

const SHA = 'a'.repeat(64);
const REPORT_A = '11111111-1111-4111-8111-111111111111';
const REPORT_B = '22222222-2222-4222-8222-222222222222';
const PATIENT_A = '33333333-3333-4333-8333-333333333333';
const EVAL = '55555555-5555-4555-8555-555555555555';
const CORR = '66666666-6666-4666-8666-666666666666';
const REVISION = '77777777-7777-4777-8777-777777777777';
const DECISION = '88888888-8888-4888-8888-888888888888';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const error = (code: string, status: number) => json({ error: { code, message: 'fixture', requestId: 'test' } }, status);
const envelope = (rows: unknown[], pageNumber: number, pageSize: number) => ({
  data: rows.slice((pageNumber - 1) * pageSize, pageNumber * pageSize),
  meta: { page: pageNumber, pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)) },
});
const query = (path: string) => Object.fromEntries(new URLSearchParams(path.split('?')[1] ?? ''));

const linkRow = (overrides: Record<string, unknown> = {}) => ({
  reportId: REPORT_A,
  patientId: PATIENT_A,
  patientLabel: 'SYN-001',
  uploadedAt: '2026-01-02T00:00:00.000Z',
  linkState: 'unverified',
  staleDecision: false,
  canDecide: true,
  ...overrides,
});
const findingRow = (overrides: Record<string, unknown> = {}) => ({
  reportId: REPORT_A,
  patientId: PATIENT_A,
  patientLabel: 'SYN-001',
  uploadedAt: '2026-01-02T00:00:00.000Z',
  reviewStatus: 'awaiting-review',
  totalFindings: 1,
  unreviewedFindings: 1,
  heldFindings: 0,
  canDecide: true,
  ...overrides,
});
const receiptRow = (overrides: Partial<ReviewQueueReceiptRow> = {}): ReviewQueueReceiptRow => ({
  receiptId: '33333333-3333-4333-8333-333333333333',
  orderId: '44444444-4444-4444-8444-444444444444',
  reportId: REPORT_A,
  patientId: PATIENT_A,
  patientLabel: 'SYN-001',
  receivedAt: '2026-01-02T00:00:00.000Z',
  entryState: 'ready',
  holdReasons: [],
  canDecide: false,
  ...overrides,
});

const previewFor = (reportId: string) => ({
  reportId,
  patientId: PATIENT_A,
  patientLabel: 'SYN-001',
  source: { sha256: SHA, objectVersion: 'v1' },
  laboratoryReport: {
    id: 'syn-lab-1',
    seriesId: 'syn-series-1',
    revision: 1,
    previousRevisionId: null,
    status: 'final',
    patientId: 'syn-patient-1',
    laboratoryId: 'syn-lab-a',
    accession: 'syn-acc-1',
    specimen: { id: 'syn-spec-1', type: 'Blood', collectedAt: '2026-01-01T00:00:00.000Z' },
    issuedAt: '2026-01-02T00:00:00.000Z',
    receivedAt: '2026-01-03T00:00:00.000Z',
    releasedBy: 'Synthetic lab',
    assay: {
      state: 'provided',
      manifest: {
        id: 'syn-assay-1',
        version: '1',
        laboratoryId: 'syn-lab-a',
        method: 'Synthetic assay; no analytical validation.',
        specimenTypes: ['Blood'],
        referenceAssembly: 'synthetic-reference-1',
        nomenclatureVersion: 'synthetic-names-1',
        targets: [
          {
            id: 'syn-target-1',
            gene: 'GENEA',
            variantClasses: ['sequence'],
            alleles: ['*1', '*2'],
            limitations: ['Synthetic fixture.'],
          },
        ],
        limitations: ['Synthetic fixture.'],
      },
    },
    findings: [
      {
        id: 'syn-finding-1',
        targetId: 'syn-target-1',
        gene: 'GENEA',
        orderScope: 'ordered',
        coverage: 'tested',
        analyticalState: 'resolved',
        interpretationState: 'interpretable',
        reportedCall: { kind: 'diplotype', originalText: 'GENEA *1/*2', value: '*1/*2', phase: 'resolved', copyNumber: 2 },
        laboratoryInterpretation: null,
        limitations: ['Synthetic fixture.'],
      },
    ],
    limitations: ['Synthetic fixture.'],
  },
  patientLink: state.previewVerified
    ? {
        reportId,
        patientId: PATIENT_A,
        state: 'verified',
        decision: { id: DECISION, decision: 'verified', method: 'person-confirmed', basisCode: 'documented-clinic-procedure', createdAt: '2026-01-06T00:00:00.000Z' },
        staleDecision: false,
      }
    : { reportId, patientId: PATIENT_A, state: 'unverified', decision: null, staleDecision: false },
  canReview: true,
  lineage: 'not-reconciled',
  synthetic: true,
  clinicalUse: 'not-approved',
  actionable: false,
});

const recordFor = (reportId: string, decided: boolean) => ({
  reportId,
  patientId: PATIENT_A,
  record: {
    id: REVISION,
    reportId,
    laboratoryId: 'syn-lab-a',
    seriesId: 'syn-series-1',
    laboratoryReportId: 'syn-lab-1',
    revision: 1,
    status: 'stored',
    createdAt: '2026-01-04T00:00:00.000Z',
    findingIds: ['syn-finding-1'],
    currentBinding: true,
    selection: null,
  },
  history: [],
  state: 'candidate-for-review',
  reasons: [],
  review: {
    status: 'awaiting-review',
    findings: [
      {
        findingId: 'syn-finding-1',
        targetId: 'syn-target-1',
        gene: 'GENEA',
        coverage: 'tested',
        analyticalState: 'resolved',
        interpretationState: 'interpretable',
        decision: decided ? 'accepted-as-evidence' : 'unreviewed',
        reasonCode: decided ? 'matches-source' : null,
        decidedAt: decided ? '2026-01-06T00:00:00.000Z' : null,
        actionable: false,
      },
    ],
    outstanding: ['review-findings'],
    evidenceOnly: true,
  },
  conflict: null,
  synthetic: true,
  clinicalUse: 'not-approved',
  actionable: false,
  independentReviewRequired: true,
});

const evaluationFor = (corrections: unknown[]) => ({
  id: EVAL,
  reportId: REPORT_A,
  patientId: PATIENT_A,
  captureId: null,
  acceptance: null,
  disposition: 'evaluated',
  holdCode: null,
  hold: null,
  knowledgeSetId: 'fixture',
  engineVersion: 'fixture',
  scope: null,
  clinicalUse: 'not-approved',
  state: 'active',
  supersededBy: null,
  results: [],
  geneStates: [],
  geneInputs: [],
  corrections,
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'rejected' },
  actionable: false,
  createdAt: '2026-01-05T00:00:00.000Z',
});
const correction = {
  id: CORR,
  evaluationId: EVAL,
  kind: 'retraction',
  reasonCode: 'wrong-patient',
  previousCorrectionId: null,
  replacementEvaluationId: null,
  note: null,
  createdAt: '2026-01-05T00:00:00.000Z',
};

// The fixture server: queue reads filter out decided rows, so a decision leaves the queue on the next read.
const state = {
  linksOff: false,
  linksFail: false,
  findingsOff: false,
  findingsFail: false,
  quarantineOff: false,
  quarantineFail: false,
  linkRows: [linkRow(), linkRow({ reportId: REPORT_B, patientLabel: 'SYN-002', canDecide: false })] as ReturnType<typeof linkRow>[],
  findingRows: [findingRow()] as (ReturnType<typeof findingRow> | ReviewQueueReceiptRow)[],
  quarantineRows: [{ reportId: REPORT_A, patientId: PATIENT_A, basisCode: 'different-person', rejectedAt: '2026-01-03T00:00:00.000Z', activeEvaluationIds: [EVAL] }],
  decidedLinks: new Set<string>(),
  decidedFindings: new Set<string>(),
  retracted: new Set<string>(),
  evalCorrections: [correction] as unknown[],
  findingDecided: false,
  previewVerified: false,
};

async function serve(path: string, init?: RequestInit) {
  const method = init?.method ?? 'GET';
  if (path.startsWith('/api/v1/review/patient-links')) {
    if (state.linksOff) return error('SERVICE_UNAVAILABLE', 503);
    if (state.linksFail) return error('INTERNAL_ERROR', 500);
    const { page: pageNumber, pageSize } = query(path);
    const rows = state.linkRows.filter((row) => !state.decidedLinks.has(row.reportId));
    return json(envelope(rows, Number(pageNumber ?? 1), Number(pageSize ?? 20)));
  }
  if (path.startsWith('/api/v1/review/findings')) {
    if (state.findingsOff) return error('SERVICE_UNAVAILABLE', 503);
    if (state.findingsFail) return error('INTERNAL_ERROR', 500);
    const { page: pageNumber, pageSize } = query(path);
    const rows = state.findingRows.filter((row) => 'receiptId' in row || !state.decidedFindings.has(row.reportId));
    return json(envelope(rows, Number(pageNumber ?? 1), Number(pageSize ?? 20)));
  }
  if (path.startsWith('/api/v1/patient-link/quarantine')) {
    if (state.quarantineOff) return error('PIPELINE_DISABLED', 503);
    if (state.quarantineFail) return error('INTERNAL_ERROR', 500);
    const { page: pageNumber, pageSize } = query(path);
    const rows = state.quarantineRows.filter((row) => row.activeEvaluationIds.some((id) => !state.retracted.has(id)));
    return json(envelope(rows, Number(pageNumber ?? 1), Number(pageSize ?? 20)));
  }
  const previewMatch = path.match(/^\/api\/v1\/reports\/([^/]+)\/structured-preview$/);
  if (previewMatch && method === 'GET') return json(previewFor(previewMatch[1]!));
  const linkMatch = path.match(/^\/api\/v1\/reports\/([^/]+)\/structured-preview\/patient-link$/);
  if (linkMatch && method === 'POST') {
    state.decidedLinks.add(linkMatch[1]!);
    return json({ id: DECISION, decision: 'verified', method: 'person-confirmed', basisCode: 'documented-clinic-procedure', createdAt: '2026-01-06T00:00:00.000Z' }, 201);
  }
  const recordMatch = path.match(/^\/api\/v1\/reports\/([^/]+)\/structured-preview\/record$/);
  if (recordMatch && method === 'GET') return json(recordFor(recordMatch[1]!, state.findingDecided));
  const reviewMatch = path.match(/^\/api\/v1\/reports\/([^/]+)\/structured-preview\/review$/);
  if (reviewMatch && method === 'POST') {
    state.decidedFindings.add(reviewMatch[1]!);
    state.findingDecided = true;
    return json(recordFor(reviewMatch[1]!, true));
  }
  if (path === `/api/v1/evaluations/${EVAL}` && method === 'GET') return json(evaluationFor(state.evalCorrections));
  if (path === `/api/v1/evaluations/${EVAL}/corrections` && method === 'POST') {
    state.retracted.add(EVAL);
    return json(
      {
        id: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        evaluationId: EVAL,
        kind: 'retraction',
        reasonCode: 'wrong-patient',
        previousCorrectionId: CORR,
        replacementEvaluationId: null,
        note: null,
        createdAt: '2026-01-06T00:00:00.000Z',
      },
      201,
    );
  }
  throw new Error(`unexpected request: ${method} ${path}`);
}

beforeEach(() => {
  auth.apiFetch.mockReset();
  state.linksOff = false;
  state.linksFail = false;
  state.findingsOff = false;
  state.findingsFail = false;
  state.quarantineOff = false;
  state.quarantineFail = false;
  state.linkRows = [linkRow(), linkRow({ reportId: REPORT_B, patientLabel: 'SYN-002', canDecide: false })];
  state.findingRows = [findingRow()];
  state.quarantineRows = [{ reportId: REPORT_A, patientId: PATIENT_A, basisCode: 'different-person', rejectedAt: '2026-01-03T00:00:00.000Z', activeEvaluationIds: [EVAL] }];
  state.decidedLinks = new Set();
  state.decidedFindings = new Set();
  state.retracted = new Set();
  state.evalCorrections = [correction];
  state.findingDecided = false;
  state.previewVerified = false;
  auth.apiFetch.mockImplementation(serve);
});

const renderQueue = () =>
  render(
    <MemoryRouter>
      <ReviewQueue />
    </MemoryRouter>,
  );
const section = (name: string) => within(screen.getByRole('region', { name }));
const postBody = (pathPart: string) => {
  const call = auth.apiFetch.mock.calls.find(([path, init]) => typeof path === 'string' && path.includes(pathPart) && (init as RequestInit | undefined)?.method === 'POST');
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};

describe('the review queue', () => {
  it('shows the four sections, the captures off state, and each queue with its rows', async () => {
    renderQueue();
    expect(screen.getByRole('region', { name: 'Captures' })).toHaveTextContent('Capture review is not available in this environment.');
    expect(screen.getByRole('region', { name: 'Captures' })).toHaveTextContent('A rejected capture leaves this queue and waits for a new upload.');
    const links = section('Patient links');
    expect(await links.findByText('2 waiting in all.')).toBeInTheDocument();
    expect(links.getByRole('link', { name: 'Open patient SYN-001' })).toBeInTheDocument();
    expect(links.getByText('Waiting for another reviewer')).toBeInTheDocument();
    const findings = section('Findings');
    expect(await findings.findByText('1 waiting in all.')).toBeInTheDocument();
    expect(findings.getByText('1 of 1 findings still need review')).toBeInTheDocument();
    const quarantine = section('Quarantine');
    expect(await quarantine.findByText('1 waiting in all.')).toBeInTheDocument();
    expect(quarantine.getByText('1 evaluations still need retraction')).toBeInTheDocument();
  });

  it('shows each section empty when nothing waits', async () => {
    state.decidedLinks = new Set([REPORT_A, REPORT_B]);
    state.decidedFindings = new Set([REPORT_A]);
    state.retracted = new Set([EVAL]);
    renderQueue();
    expect(await section('Patient links').findByText('No patient links are waiting for review.')).toBeInTheDocument();
    expect(await section('Findings').findByText('No findings are waiting for review.')).toBeInTheDocument();
    expect(await section('Quarantine').findByText('No reports are quarantined.')).toBeInTheDocument();
  });

  it('shows each section off state', async () => {
    state.linksOff = true;
    state.findingsOff = true;
    state.quarantineOff = true;
    renderQueue();
    expect(await section('Patient links').findByText('Patient-link review is not available in this environment.')).toBeInTheDocument();
    expect(await section('Findings').findByText('Finding review is not available in this environment.')).toBeInTheDocument();
    expect(await section('Quarantine').findByText('Quarantine is not available in this environment.')).toBeInTheDocument();
  });

  it('shows each section failure with its own retry, and the retry reads again', async () => {
    state.linksFail = true;
    state.findingsFail = true;
    state.quarantineFail = true;
    renderQueue();
    const links = section('Patient links');
    expect(await links.findByText('Patient links could not be loaded.')).toBeInTheDocument();
    expect(await section('Findings').findByText('Findings could not be loaded.')).toBeInTheDocument();
    expect(await section('Quarantine').findByText('Quarantine could not be loaded.')).toBeInTheDocument();
    state.linksFail = false;
    await userEvent.click(links.getByRole('button', { name: 'Retry patient links' }));
    expect(await links.findByText('2 waiting in all.')).toBeInTheDocument();
  });

  it('opens a patient-link row in place, records the decision against the fingerprint, and the row leaves on re-read', async () => {
    renderQueue();
    const links = section('Patient links');
    await userEvent.click(await links.findByRole('button', { name: 'Open review for SYN-001' }));
    expect(await screen.findByText('Patient reference on file')).toBeInTheDocument();
    expect(screen.getByText(/File fingerprint:/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Reason for decision'), 'documented-clinic-procedure');
    await userEvent.click(screen.getByLabelText(/I checked the file/));
    await userEvent.click(screen.getByRole('button', { name: 'Record patient-link decision' }));
    expect(await screen.findByText('Patient-link decision recorded.')).toBeInTheDocument();
    expect(postBody('/structured-preview/patient-link')).toEqual({
      patientId: PATIENT_A,
      sha256: SHA,
      objectVersion: 'v1',
      sourcePatientReference: 'syn-patient-1',
      decision: 'verified',
      basisCode: 'documented-clinic-procedure',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Close review' }));
    expect(await links.findByText('1 waiting in all.')).toBeInTheDocument();
    expect(links.queryByRole('link', { name: 'Open patient SYN-001' })).toBeNull();
  });

  it('disables the decide button with its reason where the row is the reviewer’s own', async () => {
    renderQueue();
    const links = section('Patient links');
    await userEvent.click(await links.findByRole('button', { name: 'Open review for SYN-002' }));
    expect(await screen.findByText('Patient reference on file')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record patient-link decision' })).toBeDisabled();
    expect(screen.getByText('You registered or uploaded this report, so another reviewer must decide it.')).toBeInTheDocument();
    expect(postBody('/structured-preview/patient-link')).toBeNull();
  });

  it('shows a receipt row as awaiting structured entry, with its hold reasons and no review to open', async () => {
    state.findingRows = [
      receiptRow(),
      receiptRow({
        receiptId: '55555555-5555-4555-8555-555555555555',
        reportId: null,
        patientLabel: 'SYN-002',
        entryState: 'held',
        holdReasons: [{ code: 'unsupported-report-status', message: 'Report status preliminary is not supported.', path: 'status' }],
      }),
    ];
    renderQueue();
    const findings = section('Findings');
    expect(await findings.findByText('2 waiting in all.')).toBeInTheDocument();
    expect(findings.getByText('Result received and ready for structured entry.')).toBeInTheDocument();
    expect(findings.getByText('Result received and held.')).toBeInTheDocument();
    expect(findings.getByText('unsupported-report-status · status — Report status preliminary is not supported.')).toBeInTheDocument();
    expect(findings.getAllByText('A clinician still needs to record this result as structured data before its findings can be reviewed.')).toHaveLength(2);
    expect(findings.queryByRole('button', { name: 'Open review for SYN-001' })).toBeNull();
    expect(findings.queryByRole('button', { name: 'Open review for SYN-002' })).toBeNull();
  });

  it('opens a findings row in place, records a finding review, and the row leaves on re-read', async () => {
    state.previewVerified = true;
    renderQueue();
    const findings = section('Findings');
    await userEvent.click(await findings.findByRole('button', { name: 'Open review for SYN-001' }));
    expect(await screen.findByText('GENEA')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Matches source' }));
    expect(await screen.findByText('Finding review recorded.')).toBeInTheDocument();
    expect(screen.getByText('Matches its source · Matches source')).toBeInTheDocument();
    expect(postBody('/structured-preview/review')).toMatchObject({
      findingId: 'syn-finding-1',
      decision: 'accepted-as-evidence',
      reasonCode: 'matches-source',
      patientLinkDecisionId: expect.any(String),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Close review' }));
    expect(await findings.findByText('No findings are waiting for review.')).toBeInTheDocument();
  });

  it('opens a quarantined row and retracts the evaluation naming the last correction', async () => {
    renderQueue();
    const quarantine = section('Quarantine');
    await userEvent.click(await quarantine.findByRole('button', { name: `Open review for ${PATIENT_A}` }));
    expect(await screen.findByText('Retract evaluation')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retract evaluation' }));
    expect(await screen.findByText('1 corrections recorded')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retract as wrong patient' }));
    expect(await screen.findByText('Evaluation retracted as wrong patient.')).toBeInTheDocument();
    expect(postBody('/corrections')).toEqual({ kind: 'retraction', reasonCode: 'wrong-patient', previousCorrectionId: CORR });
    await userEvent.click(screen.getByRole('button', { name: 'Close review' }));
    expect(await quarantine.findByText('No reports are quarantined.')).toBeInTheDocument();
  });

  it('retracts without a previous correction id when the evaluation has none', async () => {
    state.evalCorrections = [];
    renderQueue();
    const quarantine = section('Quarantine');
    await userEvent.click(await quarantine.findByRole('button', { name: `Open review for ${PATIENT_A}` }));
    await userEvent.click(screen.getByRole('button', { name: 'Retract evaluation' }));
    expect(await screen.findByText('No corrections yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retract as wrong patient' }));
    expect(await screen.findByText('Evaluation retracted as wrong patient.')).toBeInTheDocument();
    expect(postBody('/corrections')).toEqual({ kind: 'retraction', reasonCode: 'wrong-patient' });
  });

  it('pages the patient-link queue', async () => {
    state.linkRows = Array.from({ length: 21 }, (_, i) =>
      linkRow({
        reportId: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        patientLabel: `SYN-${100 + i}`,
        uploadedAt: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
      }),
    );
    renderQueue();
    const links = section('Patient links');
    expect(await links.findByText('21 waiting in all.')).toBeInTheDocument();
    await userEvent.click(links.getByRole('button', { name: 'More patient links' }));
    expect(auth.apiFetch.mock.calls.some(([path]) => typeof path === 'string' && path.includes('/api/v1/review/patient-links?page=2&pageSize=20'))).toBe(true);
    expect(await links.findByRole('link', { name: 'Open patient SYN-120' })).toBeInTheDocument();
  });
});
