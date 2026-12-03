import type { UsageDaysState } from '@/lib/usageDays';
import { Button } from '@/components/ui/Button';
import { UsageCalendarSkeleton } from './UsageCalendarSkeleton';
import { UsageCalendarYear } from './UsageCalendarYear';

/** One year's read as the calendar shows it: loading, the year, not available on this server, or a failure with Retry. */
export function UsageCalendarState({ loaded, onRetry }: { loaded: UsageDaysState; onRetry: () => void }) {
  if (loaded.state === 'loading' || loaded.state === 'idle')
    return (
      <div>
        <p role="status" className="sr-only">
          Loading the calendar…
        </p>
        <UsageCalendarSkeleton />
      </div>
    );
  if (loaded.state === 'ready') return <UsageCalendarYear days={loaded.days} />;
  if (loaded.state === 'unavailable') return <p className="text-muted-foreground">The calendar is not available on this server yet.</p>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert">{loaded.message}</p>
      <Button variant="outline" className="text-sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
