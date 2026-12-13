import { describe, expect, it } from 'vitest';
import { paginatedSchema, reviewQueueFindingRowSchema, reviewQueuePatientLinkRowSchema } from './index';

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
});
