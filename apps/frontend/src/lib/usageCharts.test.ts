import type { UsageDaysDto } from '@telesphoros/shared-types';
import { describe, expect, it } from 'vitest';
import { barsSummary, busiestDay, describeBar, monthBars, monthTrend, previousYearToLoad, sharedTop, trendFor, trendLabel, trendSentence } from './usageCharts';
import type { UsageDaysState } from './usageDays';

const dto = (overrides: Partial<UsageDaysDto>): UsageDaysDto => ({
  timeZone: 'America/Puerto_Rico',
  year: 2026,
  firstDate: '2026-03-09',
  today: '2026-10-31',
  days: [
    { date: '2026-03-09', reportsUploaded: 2 },
    { date: '2026-05-14', reportsUploaded: 9 },
    { date: '2026-05-15', reportsUploaded: 2 },
    { date: '2026-10-31', reportsUploaded: 1 },
  ],
  ...overrides,
});
const ready = (days: UsageDaysDto): UsageDaysState => ({ state: 'ready', days });

describe('month bars (specs/062-usage-charts D5)', () => {
  it('gives twelve slots with the month table totals, null where nothing can be counted, and "so far" on this month', () => {
    const bars = monthBars(dto({}));
    expect(bars.map((bar) => bar.key)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => `2026-${m}`));
    expect(bars.map((bar) => bar.value)).toEqual([null, null, 2, 0, 11, 0, 0, 0, 0, 1, null, null]);
    expect(bars.map((bar) => bar.axisLabel)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(bars[2]!.label).toBe('March 2026');
    expect(bars[9]!.label).toBe('October 2026, so far');
  });

  it('says "so far" on no month of a past year', () => {
    expect(monthBars(dto({ year: 2025, firstDate: '2025-01-01', days: [] })).some((bar) => bar.label.endsWith('so far'))).toBe(false);
  });

  it.each([
    ['2027-01-31', 'January 2027, so far: 3 reports uploaded'],
    ['2027-02-01', 'January 2027: 3 reports uploaded'],
  ])('labels January according to the Puerto Rico date %s', (today, expected) => {
    const days = dto({ year: 2027, today, days: [{ date: '2027-01-01', reportsUploaded: 3 }] });
    expect(describeBar(monthBars(days)[0]!)).toBe(expected);
  });

  it('describes a bar in the calendar words', () => {
    const [jan, , mar, apr, may] = monthBars(dto({}));
    expect(describeBar(jan!)).toBe('January 2026: not counted');
    expect(describeBar(mar!)).toBe('March 2026: 2 reports uploaded');
    expect(describeBar(apr!)).toBe('April 2026: no reports uploaded');
    expect(describeBar(may!)).toBe('May 2026: 11 reports uploaded');
    expect(describeBar({ key: '2026-06', label: 'June 2026', axisLabel: 'Jun', value: 1 })).toBe('June 2026: 1 report uploaded');
  });

  it('summarizes the total and the busiest counted month, with no average', () => {
    expect(barsSummary(2026, monthBars(dto({})))).toBe('Reports uploaded per month, 2026: 14 in total. Busiest month: May 2026, with 11 reports uploaded.');
    expect(barsSummary(2026, monthBars(dto({ days: [] })))).toBe('Reports uploaded per month, 2026: none in total.');
  });
});

describe('month trend (specs/062-usage-charts D5)', () => {
  it("covers the month's own days, null before the organization and after today, and zero for a day not listed", () => {
    const march = monthTrend(dto({}), '2026-03');
    expect(march.values).toHaveLength(31);
    expect(march.values.slice(0, 8)).toEqual(Array(8).fill(null));
    expect(march.values[8]).toBe(2);
    expect(march.values[9]).toBe(0);
    expect(march.soFar).toBe(false);
    const october = monthTrend(dto({ today: '2026-10-15' }), '2026-10');
    expect(october.values.slice(0, 15).every((value) => value !== null)).toBe(true);
    expect(october.values.slice(15)).toEqual(Array(16).fill(null));
    expect(october.soFar).toBe(true);
    expect(monthTrend(dto({}), '2026-02').values).toHaveLength(28);
    expect(monthTrend(dto({ year: 2028, firstDate: '2028-01-01', today: '2028-12-31', days: [] }), '2028-02').values).toHaveLength(29);
  });

  it('names the busiest day, the earliest on a tie, and says when there were none or nothing could be counted', () => {
    const may = monthTrend(dto({ days: [...dto({}).days, { date: '2026-05-20', reportsUploaded: 9 }] }), '2026-05');
    expect(busiestDay(may)).toEqual({ date: '2026-05-14', count: 9 });
    expect(trendSentence(may)).toBe('Busiest day: Thursday, 14 May 2026, with 9 reports uploaded.');
    expect(trendSentence(monthTrend(dto({}), '2026-04'))).toBe('No reports uploaded.');
    expect(trendSentence(monthTrend(dto({}), '2026-01'))).toBe('Not counted.');
    expect(trendLabel(monthTrend(dto({}), '2026-10'))).toBe('Reports uploaded per day, October 2026, so far');
    expect(trendLabel(may)).toBe('Reports uploaded per day, May 2026');
  });

  it('shares one top between the two cards: the busier day, and at least 1', () => {
    const days = dto({});
    expect(sharedTop([monthTrend(days, '2026-10'), monthTrend(days, '2026-05')])).toBe(9);
    expect(sharedTop([monthTrend(days, '2026-04'), monthTrend(days, '2026-01')])).toBe(1);
  });

  it("finds a month's reply by year, waits while one loads, and says not counted for a month outside the organization's dates", () => {
    const current = ready(dto({ year: 2027, firstDate: '2026-03-09', today: '2027-01-05', days: [{ date: '2027-01-02', reportsUploaded: 3 }] }));
    const previous = ready(dto({}));
    expect(trendFor('2027-01', current, { state: 'loading' })).toMatchObject({ state: 'ready', trend: { month: '2027-01', soFar: true } });
    expect(trendFor('2026-12', current, { state: 'loading' })).toEqual({ state: 'loading' });
    expect(trendFor('2026-10', current, previous)).toMatchObject({ state: 'ready', trend: { values: expect.arrayContaining([1]) } });
    expect(trendFor('2026-12', current, { state: 'failed', message: 'x' })).toEqual({ state: 'unavailable' });
    const young = ready(dto({ year: 2027, firstDate: '2027-01-02', today: '2027-01-05', days: [] }));
    const before = trendFor('2026-12', young, { state: 'idle' });
    expect(before.state === 'ready' && before.trend.values.every((value) => value === null)).toBe(true);
    expect(trendFor('2027-01', { state: 'loading' }, { state: 'idle' })).toEqual({ state: 'loading' });
    expect(trendFor('2027-01', { state: 'unavailable' }, { state: 'idle' })).toEqual({ state: 'unavailable' });
  });

  it('asks for the year before only in January, and only when the organization existed then', () => {
    expect(previousYearToLoad(ready(dto({ year: 2027, today: '2027-01-05', days: [] })))).toBe(2026);
    expect(previousYearToLoad(ready(dto({ year: 2027, firstDate: '2027-01-02', today: '2027-01-05', days: [] })))).toBeNull();
    expect(previousYearToLoad(ready(dto({})))).toBeNull();
    expect(previousYearToLoad({ state: 'loading' })).toBeNull();
  });
});
