import { describe, expect, it } from 'vitest';
import { paginatedSchema, reviewQueueFindingsResponseSchema, reviewQueueFindingRowSchema, reviewQueuePatientLinkRowSchema, reviewQueueReceiptRowSchema } from './index';

const linkRow = {
  reportId: '11111111-1111-4111-8111-111111111111',
  patientId: '22222222-2222-4222-8222-222222222222',
  patientLabel: 'SYN-001',
  uploadedAt: '2026-12-01T00:00:00.000Z',
  linkState: 'unverified',
  staleDecision: true,
  canDecide: false,
};
const findingRow = {
  reportId: '11111111-1111-4111-8111-111111111111',
  patientId: '22222222-2222-4222-8222-222222222222',
  patientLabel: 'SYN-001',
  uploadedAt: '2026-12-01T00:00:00.000Z',
  reviewStatus: 'in-progress',
  totalFindings: 3,
  unreviewedFindings: 1,
  heldFindings: 1,
  canDecide: true,
};
const receiptRow = {
  receiptId: '33333333-3333-4333-8333-333333333333',
  orderId: '44444444-4444-4444-8444-444444444444',
  reportId: '11111111-1111-4111-8111-111111111111',
  patientId: '22222222-2222-4222-8222-222222222222',
  patientLabel: 'SYN-001',
  receivedAt: '2026-12-01T00:00:00.000Z',
  entryState: 'ready',
  holdReasons: [],
  canDecide: false,
};

describe('review queue rows', () => {
  it('parses a patient-link row and a finding row, and the paginated envelope around them', () => {
    expect(reviewQueuePatientLinkRowSchema.parse(linkRow)).toEqual(linkRow);
    expect(reviewQueueFindingRowSchema.parse(findingRow)).toEqual(findingRow);
    expect(paginatedSchema(reviewQueuePatientLinkRowSchema).parse({ data: [linkRow], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } })).toEqual({
      data: [linkRow],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
  });

  it('refuses a decided link state, a review state the queue never lists, a negative count and an undeclared field', () => {
    expect(reviewQueuePatientLinkRowSchema.safeParse({ ...linkRow, linkState: 'verified' }).success).toBe(false);
    expect(reviewQueueFindingRowSchema.safeParse({ ...findingRow, reviewStatus: 'complete' }).success).toBe(false);
    expect(reviewQueueFindingRowSchema.safeParse({ ...findingRow, unreviewedFindings: -1 }).success).toBe(false);
    expect(reviewQueuePatientLinkRowSchema.safeParse({ ...linkRow, createdBy: 'syn-reviewer' }).success).toBe(false);
    expect(reviewQueueFindingRowSchema.safeParse({ ...findingRow, gene: 'GENEA' }).success).toBe(false);
  });

  it('parses a receipt row, and the findings envelope around a mixed page of finding and receipt rows', () => {
    const held = {
      ...receiptRow,
      receiptId: '55555555-5555-4555-8555-555555555555',
      reportId: null,
      entryState: 'held',
      holdReasons: [{ code: 'unsupported-report-status', message: 'Report status preliminary is not supported.', path: 'status' }],
    };
    expect(reviewQueueReceiptRowSchema.parse(receiptRow)).toEqual(receiptRow);
    expect(reviewQueueReceiptRowSchema.parse(held)).toEqual(held);
    expect(reviewQueueFindingsResponseSchema.parse({ data: [findingRow, held], meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 } })).toEqual({
      data: [findingRow, held],
      meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
    });
  });

  it('refuses a receipt row that claims a decision, an entry state the queue never lists, or an undeclared field', () => {
    expect(reviewQueueReceiptRowSchema.safeParse({ ...receiptRow, canDecide: true }).success).toBe(false);
    expect(reviewQueueReceiptRowSchema.safeParse({ ...receiptRow, entryState: 'resulted' }).success).toBe(false);
    expect(reviewQueueReceiptRowSchema.safeParse({ ...receiptRow, gene: 'CYP2D6' }).success).toBe(false);
    expect(reviewQueueReceiptRowSchema.safeParse({ ...receiptRow, holdReasons: [{ code: 'assay-manifest-mismatch', message: 'Mismatched.', extra: true }] }).success).toBe(false);
  });
});
