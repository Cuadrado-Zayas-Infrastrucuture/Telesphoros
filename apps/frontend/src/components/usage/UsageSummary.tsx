import type { UsageDto } from '@telesphoros/shared-types';
import { Skeleton } from '@/components/ui/Skeleton';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsSection } from '@/components/settings/SettingsSection';
import { formatBytes, formatCount, monthName } from '@/lib/usage';
import { sharedTop, type TrendState, trendFor } from '@/lib/usageCharts';
import type { UsageDaysState } from '@/lib/usageDays';
import { UsageMonthTrend } from './UsageMonthTrend';

/** The page's reads of `/usage/days`: this year, and the year before when January needs it (specs/060 D5). */
export interface UsageDaysReads {
  current: UsageDaysState;
  previous: UsageDaysState;
}

/**
 * Shared loading and loaded layout: two months, each with its daily trend (specs/060), then storage. Null renders decorative placeholders,
 * never invented counts.
 */
export function UsageSummary({ usage, days }: { usage: UsageDto | null; days: UsageDaysReads }) {
  const [current, previous] = usage?.months ?? [];
  const trends: Array<TrendState | null> = [current, previous].map((month) => (month ? trendFor(month.month, days.current, days.previous) : null));
  // J4: one scale for both cards, so a quiet month looks quiet beside a busy one.
  const top = sharedTop(trends.flatMap((trend) => (trend?.state === 'ready' ? [trend.trend] : [])));
  const figure = (value: number | undefined, format = formatCount) =>
    value === undefined ? (
      <span className="relative block w-16">
        <span className="invisible">0</span>
        <Skeleton className="absolute inset-0" />
      </span>
    ) : (
      format(value)
    );
  return (
    <div aria-hidden={usage === null || undefined} className="flex flex-col gap-6 tabular-nums">
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { month: current, trend: trends[0]!, title: current ? `${monthName(current.month)}, so far` : 'This month, so far', id: 'usage-current' },
          { month: previous, trend: trends[1]!, title: previous ? monthName(previous.month) : 'Last month', id: 'usage-previous' },
        ].map(({ month, trend, title, id }) => (
          <SettingsSection key={id} id={id} title={title}>
            <dl>
              <SettingsRow label="Reports uploaded">{figure(month?.reportsUploaded)}</SettingsRow>
              <SettingsRow label="Evaluations with results">{figure(month?.evaluations.evaluated)}</SettingsRow>
              <SettingsRow label="Evaluations held">{figure(month?.evaluations.held)}</SettingsRow>
            </dl>
            <UsageMonthTrend trend={trend} top={top} />
          </SettingsSection>
        ))}
      </div>
      <SettingsSection id="usage-storage" title="Storage" description="Report files that are uploaded and not deleted, by their recorded size.">
        <dl>
          <SettingsRow label="Report files">{figure(usage?.storage.reportFiles)}</SettingsRow>
          <SettingsRow label="Total size">{figure(usage?.storage.reportBytes, formatBytes)}</SettingsRow>
        </dl>
      </SettingsSection>
    </div>
  );
}
