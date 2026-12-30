import { useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, ClipboardCheck, Dna, HeartPulse, Pill, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useElementWidth } from '@/hooks/useElementWidth';
import type { TimelineEvent, TimelineWords } from '@/lib/patientTimeline';
import { cn } from '@/lib/utils';
import { TimelineEntry } from './TimelineEntry';

const lanes = {
  medicationsLane: Pill,
  pgxLane: Dna,
  decisionsLane: ClipboardCheck,
  outcomesLane: HeartPulse,
  followupsLane: CalendarClock,
  patientLane: UserRound,
};

function laneOf(event: TimelineEvent): keyof typeof lanes {
  switch (event.kind) {
    case 'medication':
      return 'medicationsLane';
    case 'report-attached':
    case 'report-link-verified':
    case 'evaluation-recorded':
      return 'pgxLane';
    case 'decision':
      return 'decisionsLane';
    case 'follow-up':
      return event.assessment ? 'outcomesLane' : 'followupsLane';
    case 'patient-added':
    case 'demographics':
      return 'patientLane';
  }
}

// Group by local recording day, matching the timestamps in the existing list. Columns are discrete dates, never an elapsed-time scale.
const dayOf = (event: TimelineEvent) => new Date(event.at).toDateString();

export interface PlotProps {
  events: readonly TimelineEvent[];
  words: TimelineWords;
  canReadFollowups: boolean;
}

export function TimelinePlot({ events, words, canReadFollowups }: PlotProps) {
  const [plot, width] = useElementWidth<HTMLDivElement>();
  const [selection, select] = useState<string>();
  // Retain only the key so a correction on refresh always replaces the displayed evidence.
  const selected = events.find((event) => event.key === selection) ?? events[0];
  if (!selected) return null;
  const groups = new Map<string, TimelineEvent[]>();
  for (const event of events) {
    const day = dayOf(event);
    const existing = groups.get(day);
    if (existing) existing.push(event);
    else groups.set(day, [event]);
  }
  const days = [...groups.values()];
  const size = width ? Math.max(1, Math.min(6, Math.floor((width - 130) / 92))) : 6;
  const index = days.findIndex((day) => day.includes(selected));
  const start = Math.floor(index / size) * size;
  const end = Math.min(days.length, start + size);
  const columns = days.slice(start, end).reverse();
  const selectedLane = laneOf(selected);
  const details = days[index]!.filter((event) => laneOf(event) === selectedLane);
  return (
    <div ref={plot}>
      {days.length > size && (
        <div className="flex items-center justify-between gap-1 px-1 py-1">
          <Button size="sm" variant="ghost" aria-label={words.earlier} disabled={end === days.length} onClick={() => select(days[end]?.[0]?.key)}>
            <ChevronLeft size={18} aria-hidden />
          </Button>
          <span className="text-center text-sm font-medium tabular-nums" role="status">
            {words.range(days.length - end + 1, days.length - start, days.length)}
          </span>
          <Button size="sm" variant="ghost" aria-label={words.later} disabled={start === 0} onClick={() => select(days[start - size]?.[0]?.key)}>
            <ChevronRight size={18} aria-hidden />
          </Button>
        </div>
      )}
      <div className="flex border-t border-divider bg-background text-sm text-muted-foreground">
        <span className="flex w-32 shrink-0 items-center px-3 font-medium">{words.recorded}</span>
        {columns.map((day) => {
          const date = new Date(day[0]!.at);
          return (
            <div
              key={dayOf(day[0]!)}
              className={cn(
                'min-w-0 flex-1 border-l border-divider border-t-2 py-2 text-center tabular-nums',
                day.includes(selected) ? 'border-t-primary bg-muted font-semibold text-primary' : 'border-t-transparent',
              )}
            >
              {date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              <span className="block text-xs">{date.getFullYear()}</span>
            </div>
          );
        })}
      </div>
      {(Object.keys(lanes) as (keyof typeof lanes)[]).map((lane) => {
        if (!canReadFollowups && (lane === 'followupsLane' || lane === 'outcomesLane')) return null;
        const Icon = lanes[lane];
        return (
          <div key={lane} className="flex border-t border-divider text-sm">
            <div className="flex w-32 shrink-0 items-center gap-2 pl-2 font-medium">
              <Icon aria-hidden size={16} className="shrink-0 text-primary" />
              {words[lane]}
            </div>
            {columns.map((day) => {
              const group = day.filter((event) => laneOf(event) === lane);
              const active = group.includes(selected);
              const label = group.length > 1 ? words.events(group.length) : group[0]?.marker;
              return (
                <div
                  key={dayOf(day[0]!)}
                  className={cn('flex min-h-12 min-w-0 flex-1 items-center justify-center border-l border-divider p-1', day.includes(selected) && 'bg-background')}
                >
                  {group.length > 0 && (
                    <Button
                      size="sm"
                      variant={active ? 'default' : 'ghost'}
                      className={cn('h-auto min-h-control w-full rounded-md px-1 py-1 text-sm wrap-anywhere whitespace-normal', !active && 'text-primary')}
                      aria-pressed={active}
                      aria-label={`${label} — ${words[lane]} — ${group.map((event) => event.text).join(' / ')}`}
                      onClick={() => select(group[0]!.key)}
                    >
                      <span className={cn(!active && (lane === 'medicationsLane' ? 'w-full border-l-2 border-primary bg-muted px-1 py-1' : 'underline underline-offset-4'))}>
                        {label}
                      </span>
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      <p className="border-t border-divider px-4 py-2 text-xs text-muted-foreground">{days.length === 1 ? words.oneDay : words.spacing}</p>
      <div aria-live="polite" className="rounded-b-xl border-t border-divider bg-surface px-4 py-3 text-sm">
        <h3 className="font-semibold">{words.dateGroup(words[selectedLane], new Date(selected.at).toLocaleDateString(undefined, { dateStyle: 'medium' }))}</h3>
        {details.map((event) => (
          <p key={event.key} className="wrap-anywhere">
            <TimelineEntry event={event} expanded />
          </p>
        ))}
      </div>
    </div>
  );
}
