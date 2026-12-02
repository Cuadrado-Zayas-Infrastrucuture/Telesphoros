import { useId } from 'react';
import { Sparkline } from '@/components/arc/Sparkline';
import { Skeleton } from '@/components/ui/Skeleton';
import { type TrendState, trendLabel, trendSentence } from '@/lib/usageCharts';

/**
 * The daily trend at the foot of a month card (specs/060-usage-charts D6). Every state has the same box: the label, a 48 px plot and two lines
 * for the sentence (D7), so the cards and the storage section below never move. `null` is the card still loading.
 */
export function UsageMonthTrend({ trend, top }: { trend: TrendState | null; top: number }) {
  const sentenceId = useId();
  const waiting = trend === null || trend.state === 'loading';
  const drawn = trend?.state === 'ready' && trend.trend.values.some((value) => value !== null) ? trend.trend : null;
  return (
    <div data-slot="usage-trend" className="flex flex-col gap-2 border-t border-divider px-2 pt-4">
      <p className="text-sm text-muted-foreground">Per day</p>
      {drawn ? (
        <Sparkline values={drawn.values} top={top} label={trendLabel(drawn)} describedBy={sentenceId} />
      ) : waiting ? (
        <Skeleton className="h-12 w-full" />
      ) : (
        <div className="h-12" />
      )}
      <div id={sentenceId} className="min-h-10 text-sm text-pretty">
        {waiting ? (
          <span className="relative block h-5 w-56 max-w-full">
            <Skeleton className="absolute inset-0" />
          </span>
        ) : trend.state === 'unavailable' ? (
          <span className="text-muted-foreground">Daily trend not available.</span>
        ) : (
          trendSentence(trend.trend)
        )}
      </div>
    </div>
  );
}
