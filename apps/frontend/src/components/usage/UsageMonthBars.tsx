import { useMemo } from 'react';
import type { UsageDaysDto } from '@telesphoros/shared-types';
import { BarChart } from '@/components/arc/BarChart';
import { barsSummary, describeBar, monthBars } from '@/lib/usageCharts';

/**
 * Reports uploaded per month of the year on show (specs/060-usage-charts D5, D6), between the calendar's key and the month table, which holds
 * the same figures as the accessible record.
 */
export function UsageMonthBars({ days }: { days: UsageDaysDto }) {
  const bars = useMemo(() => monthBars(days), [days]);
  return (
    <div data-chart="usage-month-bars">
      <BarChart
        data={bars}
        caption="Per month"
        label="Reports uploaded per month"
        category="month"
        summary={barsSummary(days.year, bars)}
        describe={describeBar}
        hint="Point at a month, or use the arrow keys, to see its count."
      />
    </div>
  );
}
