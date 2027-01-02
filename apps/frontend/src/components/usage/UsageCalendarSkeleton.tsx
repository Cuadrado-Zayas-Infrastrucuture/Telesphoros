// Composed after the shadcn/ui Skeleton pattern (https://ui.shadcn.com/docs/components/base/skeleton, MIT).
import { CalendarReadout } from './UsageCalendarYear';
import { Skeleton } from '@/components/ui/Skeleton';

/**
 * The calendar while it loads: the summary line, the grid's block, the month chart's block, then the closed "Monthly figures" disclosure. The
 * loader's status text announces it. The chart's block has the loaded chart's own box (specs/062 D7): its caption, the plot and axis
 * (176 + 24 px), and the two-line readout. The disclosure row has the summary's 44 px height.
 */
export function UsageCalendarSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      <Skeleton className="h-lh w-72 max-w-full max-sm:h-20" />
      <Skeleton className="h-32 w-full" />
      <div className="invisible flex flex-col gap-4">
        <CalendarReadout />
      </div>
      <div data-placeholder="usage-month-bars" className="flex flex-col gap-2">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-50 w-full" />
        <div className="h-10" />
      </div>
      <div className="border-t border-divider">
        <div className="flex min-h-control items-center">
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
    </div>
  );
}
