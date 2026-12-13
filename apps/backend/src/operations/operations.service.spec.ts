import { medicationListReviewCadence, medicationListReviewDue } from './operations.service';

describe('medication-list review cadence (issue #246: second Tuesday, 09:00 America/Puerto_Rico)', () => {
  it('lands on the issue’s own dates: 10 November 2026, then 8 December 2026, at 13:00 UTC', () => {
    expect(medicationListReviewDue(2026, 10).toISOString()).toBe('2026-11-10T13:00:00.000Z');
    expect(medicationListReviewDue(2026, 11).toISOString()).toBe('2026-12-08T13:00:00.000Z');
    expect(medicationListReviewDue(2027, 0).toISOString()).toBe('2027-01-12T13:00:00.000Z');
  });

  it('before this month’s due time, next due is this month and the last due is last month’s', () => {
    const cadence = medicationListReviewCadence(new Date('2026-12-01T12:00:00Z'), '2026-11-10T14:00:00.000Z');
    expect(cadence).toEqual({ nextDueAt: '2026-12-08T13:00:00.000Z', overdue: false });
  });

  it('after the due time with no run since it, the review is overdue and next due is next month', () => {
    const cadence = medicationListReviewCadence(new Date('2026-12-13T12:00:00Z'), null);
    expect(cadence).toEqual({ nextDueAt: '2027-01-12T13:00:00.000Z', overdue: true });
    expect(medicationListReviewCadence(new Date('2026-12-13T12:00:00Z'), '2026-11-10T14:00:00.000Z').overdue).toBe(true);
  });

  it('a run recorded since the due time clears the overdue state', () => {
    expect(medicationListReviewCadence(new Date('2026-12-13T12:00:00Z'), '2026-12-09T15:00:00.000Z').overdue).toBe(false);
  });
});
