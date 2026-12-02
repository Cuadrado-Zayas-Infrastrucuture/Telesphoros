import type { UsageDaysDto } from '@telesphoros/shared-types';
import { formatCount, monthName, reportsUploadedText } from './usage';
import { buildUsageCalendar, dayName } from './usageCalendar';
import type { UsageDaysState } from './usageDays';

/**
 * Data for the two Usage charts (specs/060-usage-charts D5). Pure, so it is tested without a browser. Both charts read the `GET /usage/days`
 * reply the calendar already uses; nothing here asks the API. Dates stay the API's Puerto Rico `YYYY-MM-DD` strings and compare as text.
 */

export interface MonthBar {
  /** `YYYY-MM`. */
  key: string;
  /** "March 2026", or "December 2026, so far" for the month that holds today. */
  label: string;
  /** The calendar's short month name, under the bar. */
  axisLabel: string;
  /** The month table's own total; `null` when no day of the month can have counts. */
  value: number | null;
}

/** Twelve slots, January to December of the reply's year, with the same totals as the month table below the chart. */
export function monthBars(days: UsageDaysDto): MonthBar[] {
  const thisMonth = days.today.slice(0, 7);
  return buildUsageCalendar(days).months.map(({ month, reportsUploaded }, index) => {
    const key = `${days.year}-${String(index + 1).padStart(2, '0')}`;
    return { key, label: `${month} ${days.year}${key === thisMonth ? ', so far' : ''}`, axisLabel: month.slice(0, 3), value: reportsUploaded };
  });
}

/** What one bar says, in the readout and as the slider's value text (D6, D8). */
export function describeBar(bar: MonthBar): string {
  const count = bar.value === null ? 'not counted' : bar.value === 0 ? 'no reports uploaded' : reportsUploadedText(bar.value);
  return `${bar.label}: ${count}`;
}

/** The drawing's name: the year's total and its busiest counted month. Months not counted are neither highest nor lowest (D8). No average (J3). */
export function barsSummary(year: number, bars: MonthBar[]): string {
  let total = 0;
  let busiest: { label: string; value: number } | undefined;
  for (const bar of bars) {
    if (bar.value === null) continue;
    total += bar.value;
    if (bar.value > 0 && (busiest === undefined || bar.value > busiest.value)) busiest = { label: bar.label, value: bar.value };
  }
  const most = busiest ? ` Busiest month: ${busiest.label}, with ${reportsUploadedText(busiest.value)}.` : '';
  return `Reports uploaded per month, ${year}: ${total === 0 ? 'none' : formatCount(total)} in total.${most}`;
}

export interface MonthTrend {
  /** `YYYY-MM`. */
  month: string;
  /** One value per day of the month (28 to 31): the day's uploads, or `null` for a day that cannot have counts (before the organization, after today). */
  values: Array<number | null>;
  /** The month holds today, so it is not over. */
  soFar: boolean;
}

/** One month's days from a reply. A day the reply does not list had no uploads. Only call it with the reply for the month's own year. */
export function monthTrend(days: UsageDaysDto, month: string): MonthTrend {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const length = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const counts = new Map(days.days.map((day) => [day.date, day.reportsUploaded]));
  const values = Array.from({ length }, (_, day) => {
    const date = `${month}-${String(day + 1).padStart(2, '0')}`;
    return date < days.firstDate || date > days.today ? null : (counts.get(date) ?? 0);
  });
  return { month, values, soFar: days.today.startsWith(month) };
}

export type TrendState = { state: 'loading' } | { state: 'unavailable' } | { state: 'ready'; trend: MonthTrend };

/** Which reply holds a month's days (D5), and what a card shows while none does. */
export function trendFor(month: string, current: UsageDaysState, previous: UsageDaysState): TrendState {
  const year = Number(month.slice(0, 4));
  for (const read of [current, previous]) {
    if (read.state === 'ready' && read.days.year === year) return { state: 'ready', trend: monthTrend(read.days, month) };
  }
  if (current.state === 'loading' || previous.state === 'loading') return { state: 'loading' };
  // A month wholly before the organization or after today has no counts in any year's reply, so the current reply can say so.
  if (current.state === 'ready' && (month < current.days.firstDate.slice(0, 7) || month > current.days.today.slice(0, 7))) {
    return { state: 'ready', trend: monthTrend(current.days, month) };
  }
  return { state: 'unavailable' };
}

/** In January the previous month lies in the year before. It is asked for only when the organization existed then (the route answers 400 otherwise). */
export function previousYearToLoad(current: UsageDaysState): number | null {
  if (current.state !== 'ready') return null;
  const { year, firstDate, today } = current.days;
  if (today.slice(0, 7) !== `${year}-01`) return null;
  return Number(firstDate.slice(0, 4)) <= year - 1 ? year - 1 : null;
}

/** J4: both cards share one scale, from zero to the busier month's busiest day, so a quiet month looks quiet. At least 1. */
export function sharedTop(trends: MonthTrend[]): number {
  return Math.max(1, ...trends.flatMap((trend) => trend.values.filter((value): value is number => value !== null)));
}

/** The busiest day of a month, the earliest on a tie; none when no day had uploads. */
export function busiestDay(trend: MonthTrend): { date: string; count: number } | undefined {
  let best: { date: string; count: number } | undefined;
  trend.values.forEach((value, day) => {
    if (value !== null && value > 0 && (best === undefined || value > best.count)) best = { date: `${trend.month}-${String(day + 1).padStart(2, '0')}`, count: value };
  });
  return best;
}

/** The one sentence under a trend (D6). It names the busiest day and never the month's total, which the card already gives from `/usage`. */
export function trendSentence(trend: MonthTrend): string {
  if (trend.values.every((value) => value === null)) return 'Not counted.';
  const busiest = busiestDay(trend);
  return busiest ? `Busiest day: ${dayName(busiest.date)}, with ${reportsUploadedText(busiest.count)}.` : 'No reports uploaded.';
}

/** The trend's name for assistive technology (D8). */
export function trendLabel(trend: MonthTrend): string {
  return `Reports uploaded per day, ${monthName(trend.month)}${trend.soFar ? ', so far' : ''}`;
}
