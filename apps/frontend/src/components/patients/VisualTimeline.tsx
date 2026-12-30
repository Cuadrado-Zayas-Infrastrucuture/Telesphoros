import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { TimelinePlot, type PlotProps } from './TimelinePlot';

export function VisualTimeline({ events, words, readAt, canReadFollowups }: PlotProps & { readAt: Date }) {
  const [period, setPeriod] = useState(0);
  const periods = [
    [30, words.month],
    [90, words.quarter],
    [365, words.year],
    [0, words.loaded],
  ] as const;
  // Filter on local calendar days, including the day of the read. Preserve holds outside the selected period.
  const first = new Date(readAt);
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - period + 1);
  const visible = period ? events.filter((event) => Date.parse(event.at) >= first.getTime() && Date.parse(event.at) <= readAt.getTime()) : events;
  const holds = events.flatMap((event) => event.currentHolds ?? []);
  return (
    <div className="min-w-0 rounded-xl border border-divider bg-panel">
      {holds.length > 0 && (
        <div className="rounded-t-xl bg-warning-surface px-4 py-2 text-sm text-warning">
          <h3 className="font-semibold">{words.recordedHolds}</h3>
          {holds.map((line, i) => (
            <p key={i} className="wrap-anywhere">
              {line}
            </p>
          ))}
        </div>
      )}

      <div role="group" aria-label={words.period} className="flex flex-wrap gap-x-2 px-2 sm:gap-x-4 sm:px-4">
        {periods.map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant="ghost"
            className={cn('rounded-none border-b-2 px-1', value === period ? 'border-primary text-primary' : 'border-transparent text-muted-foreground')}
            aria-pressed={value === period}
            onClick={() => setPeriod(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {visible.length ? (
        <TimelinePlot key={period} events={visible} words={words} canReadFollowups={canReadFollowups} />
      ) : (
        <p className="border-t border-divider p-4 text-sm" role="status">
          {words.noEvents}
        </p>
      )}
    </div>
  );
}
