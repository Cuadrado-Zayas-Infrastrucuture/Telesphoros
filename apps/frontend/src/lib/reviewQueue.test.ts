import { describe, expect, it, vi } from 'vitest';
import type { EvaluationDto, StructuredPreview, StructuredRecordState } from '@telesphoros/shared-types';
import {
  decidePatientLink,
  lastCorrectionId,
  readEvaluation,
  readFindingsQueue,
  readPatientLinkQueue,
  readQuarantine,
  readStructuredPreview,
  readStructuredRecord,
  retractEvaluation,
  reviewFinding,
} from '@/lib/reviewQueue';

const SHA = 'a'.repeat(64);
const REPORT_A = '11111111-1111-4111-8111-111111111111';
const REPORT_B = '22222222-2222-4222-8222-222222222222';
const PATIENT_A = '33333333-3333-4333-8333-333333333333';
const EVAL = '55555555-5555-4555-8555-555555555555';
const CORR = '66666666-6666-4666-8666-666666666666';
const REVISION = '77777777-7777-4777-8777-777777777777';
const DECISION = '88888888-8888-4888-8888-888888888888';
const REQUEST = '99999999-9999-4999-8999-999999999999';

const signal = new AbortController().signal;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const error = (code: string, status: number) => json({ error: { code, message: 'fixture', requestId: 'test' } }, status);
const page = (data: unknown[], total: number, pageNumber = 1, pageSize = 20) => ({
  data,
  meta: { page: pageNumber, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
});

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
const quarantineRow = (overrides: Record<string, unknown> = {}) => ({
  reportId: REPORT_A,
  patientId: PATIENT_A,
  basisCode: 'different-person',
  rejectedAt: '2026-01-03T00:00:00.000Z',
  activeEvaluationIds: [EVAL],
  ...overrides,
});

const preview: StructuredPreview = {
  reportId: REPORT_A,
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
  patientLink: { reportId: REPORT_A, patientId: PATIENT_A, state: 'unverified', decision: null, staleDecision: false },
  canReview: true,
  lineage: 'not-reconciled',
  synthetic: true,
  clinicalUse: 'not-approved',
  actionable: false,
};

const record: StructuredRecordState = {
  reportId: REPORT_A,
  patientId: PATIENT_A,
  record: {
    id: REVISION,
    reportId: REPORT_A,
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
        decision: 'unreviewed',
        reasonCode: null,
        decidedAt: null,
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
};

const evaluation: EvaluationDto = {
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
  corrections: [
    {
      id: CORR,
      evaluationId: EVAL,
      kind: 'retraction',
      reasonCode: 'wrong-patient',
      previousCorrectionId: null,
      replacementEvaluationId: null,
      note: null,
      createdAt: '2026-01-05T00:00:00.000Z',
    },
  ],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'rejected' },
  actionable: false,
  createdAt: '2026-01-05T00:00:00.000Z',
};

describe('the patient-link queue read', () => {
  it('lists rows oldest first with their total, and keeps canDecide', async () => {
    const apiFetch = vi.fn(async () => json(page([linkRow({ reportId: REPORT_B, uploadedAt: '2026-01-03T00:00:00.000Z' }), linkRow({ canDecide: false })], 2)));
    const result = await readPatientLinkQueue(apiFetch, 1, signal);
    expect(result).toEqual({
      state: 'listed',
      total: 2,
      rows: [expect.objectContaining({ reportId: REPORT_A, canDecide: false }), expect.objectContaining({ reportId: REPORT_B })],
    });
    expect(apiFetch).toHaveBeenCalledWith('/api/v1/review/patient-links?page=1&pageSize=20', { signal });
  });

  it('asks for the requested page', async () => {
    const apiFetch = vi.fn(async () => json(page([], 0, 2)));
    await readPatientLinkQueue(apiFetch, 2, signal);
    expect(apiFetch).toHaveBeenCalledWith('/api/v1/review/patient-links?page=2&pageSize=20', { signal });
  });

  it('reads a switched-off queue as off, not as a failure', async () => {
    const apiFetch = vi.fn(async () => error('SERVICE_UNAVAILABLE', 503));
    await expect(readPatientLinkQueue(apiFetch, 1, signal)).resolves.toEqual({ state: 'off' });
  });

  it('fails on any other refusal, and on an answer for another page', async () => {
    await expect(
      readPatientLinkQueue(
        vi.fn(async () => error('PIPELINE_DISABLED', 503)),
        1,
        signal,
      ),
    ).rejects.toThrow('Patient links could not be loaded.');
    await expect(
      readPatientLinkQueue(
        vi.fn(async () => error('FORBIDDEN', 403)),
        1,
        signal,
      ),
    ).rejects.toThrow('Patient links could not be loaded.');
    await expect(
      readPatientLinkQueue(
        vi.fn(async () => json(page([], 0, 2))),
        1,
        signal,
      ),
    ).rejects.toThrow('Patient links could not be loaded.');
  });
});

describe('the findings queue read', () => {
  it('lists rows with their counts, and reads a switched-off queue as off', async () => {
    const apiFetch = vi.fn(async () => json(page([findingRow()], 1)));
    await expect(readFindingsQueue(apiFetch, 1, signal)).resolves.toEqual({
      state: 'listed',
      total: 1,
      rows: [expect.objectContaining({ totalFindings: 1, unreviewedFindings: 1, heldFindings: 0 })],
    });
    await expect(
      readFindingsQueue(
        vi.fn(async () => error('SERVICE_UNAVAILABLE', 503)),
        1,
        signal,
      ),
    ).resolves.toEqual({ state: 'off' });
    await expect(
      readFindingsQueue(
        vi.fn(async () => error('INTERNAL_ERROR', 500)),
        1,
        signal,
      ),
    ).rejects.toThrow('Findings could not be loaded.');
  });
});

describe('the quarantine read', () => {
  it('lists rows oldest first by rejection, and reads a pipeline-off answer as off', async () => {
    const apiFetch = vi.fn(async () => json(page([quarantineRow({ reportId: REPORT_B, rejectedAt: '2026-01-04T00:00:00.000Z' }), quarantineRow()], 2)));
    await expect(readQuarantine(apiFetch, 1, signal)).resolves.toEqual({
      state: 'listed',
      total: 2,
      rows: [expect.objectContaining({ reportId: REPORT_A }), expect.objectContaining({ reportId: REPORT_B })],
    });
    await expect(
      readQuarantine(
        vi.fn(async () => error('PIPELINE_DISABLED', 503)),
        1,
        signal,
      ),
    ).resolves.toEqual({ state: 'off' });
    await expect(
      readQuarantine(
        vi.fn(async () => error('SERVICE_UNAVAILABLE', 503)),
        1,
        signal,
      ),
    ).rejects.toThrow('Quarantine could not be loaded.');
  });
});

describe('the evidence reads', () => {
  it('reads the structured preview and refuses a mismatched report', async () => {
    await expect(
      readStructuredPreview(
        vi.fn(async () => json(preview)),
        REPORT_A,
        signal,
      ),
    ).resolves.toMatchObject({ reportId: REPORT_A, canReview: true });
    await expect(
      readStructuredPreview(
        vi.fn(async () => json(preview)),
        REPORT_B,
        signal,
      ),
    ).rejects.toThrow('The stored file could not be read.');
    await expect(
      readStructuredPreview(
        vi.fn(async () => error('UNSUPPORTED_SOURCE', 422)),
        REPORT_A,
        signal,
      ),
    ).rejects.toThrow('This file is not a supported synthetic package.');
  });

  it('reads the saved-findings record and refuses a mismatched report', async () => {
    await expect(
      readStructuredRecord(
        vi.fn(async () => json(record)),
        REPORT_A,
        signal,
      ),
    ).resolves.toMatchObject({ reportId: REPORT_A, state: 'candidate-for-review' });
    await expect(
      readStructuredRecord(
        vi.fn(async () => json(record)),
        REPORT_B,
        signal,
      ),
    ).rejects.toThrow('Saved findings could not be read.');
  });
});

describe('the decision writes', () => {
  it('records a patient-link decision against the preview fingerprint, and refuses a changed report', async () => {
    const apiFetch = vi.fn(async () =>
      json({ id: DECISION, decision: 'verified', method: 'person-confirmed', basisCode: 'documented-clinic-procedure', createdAt: '2026-01-06T00:00:00.000Z' }, 201),
    );
    const body = {
      patientId: PATIENT_A,
      sha256: SHA,
      objectVersion: 'v1',
      sourcePatientReference: 'syn-patient-1',
      decision: 'verified',
      basisCode: 'documented-clinic-procedure',
    } as const;
    await expect(decidePatientLink(apiFetch, REPORT_A, body)).resolves.toMatchObject({ id: DECISION, decision: 'verified' });
    expect(apiFetch).toHaveBeenCalledWith(`/api/v1/reports/${REPORT_A}/structured-preview/patient-link`, expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }));
    await expect(
      decidePatientLink(
        vi.fn(async () => error('CONFLICT', 409)),
        REPORT_A,
        body,
      ),
    ).rejects.toThrow('The report or patient changed');
  });

  it('records a finding review and returns the new record state, and refuses a changed evidence', async () => {
    const apiFetch = vi.fn(async () => json(record));
    const body = {
      requestId: REQUEST,
      revisionId: REVISION,
      patientId: PATIENT_A,
      sha256: SHA,
      objectVersion: 'v1',
      patientLinkDecisionId: DECISION,
      findingId: 'syn-finding-1',
      decision: 'accepted-as-evidence',
      reasonCode: 'matches-source',
    } as const;
    await expect(reviewFinding(apiFetch, REPORT_A, body)).resolves.toMatchObject({ reportId: REPORT_A });
    expect(apiFetch).toHaveBeenCalledWith(`/api/v1/reports/${REPORT_A}/structured-preview/review`, expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }));
    await expect(
      reviewFinding(
        vi.fn(async () => error('CONFLICT', 409)),
        REPORT_A,
        body,
      ),
    ).rejects.toThrow('The evidence may have changed');
  });
});

describe('the quarantine retraction', () => {
  it('learns the last correction id from the evaluation read, and omits it when there is none', async () => {
    await expect(
      readEvaluation(
        vi.fn(async () => json(evaluation)),
        EVAL,
        signal,
      ),
    ).resolves.toMatchObject({ id: EVAL });
    expect(lastCorrectionId(evaluation)).toBe(CORR);
    expect(lastCorrectionId({ ...evaluation, corrections: [] })).toBeUndefined();
  });

  it('retracts as wrong-patient naming the last correction, and refuses a stale chain', async () => {
    const apiFetch = vi.fn(async () =>
      json(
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
      ),
    );
    await retractEvaluation(apiFetch, EVAL, CORR);
    expect(apiFetch).toHaveBeenCalledWith(
      `/api/v1/evaluations/${EVAL}/corrections`,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'retraction', reasonCode: 'wrong-patient', previousCorrectionId: CORR }) }),
    );
    const fresh = vi.fn(async () =>
      json(
        {
          id: 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          evaluationId: EVAL,
          kind: 'retraction',
          reasonCode: 'wrong-patient',
          previousCorrectionId: null,
          replacementEvaluationId: null,
          note: null,
          createdAt: '2026-01-06T00:00:00.000Z',
        },
        201,
      ),
    );
    await retractEvaluation(fresh, EVAL);
    expect(fresh).toHaveBeenCalledWith(
      `/api/v1/evaluations/${EVAL}/corrections`,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'retraction', reasonCode: 'wrong-patient' }) }),
    );
    await expect(
      retractEvaluation(
        vi.fn(async () => error('CONFLICT', 409)),
        EVAL,
        CORR,
      ),
    ).rejects.toThrow('This evaluation changed since it was loaded.');
  });
});
