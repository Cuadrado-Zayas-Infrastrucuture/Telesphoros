import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TimelineEvent } from '@/lib/patientTimeline';
import { cn } from '@/lib/utils';
import { showResults } from './GenomicDecisionControl';

export function TimelineEntry({ event, expanded = false }: { event: TimelineEvent; expanded?: boolean }) {
  return event.href ? (
    <Link
      className={cn('flex min-h-control flex-1 items-center justify-between gap-2 py-1 wrap-anywhere text-primary underline-offset-4 hover:underline', expanded && 'underline')}
      to={event.href}
      onClick={event.showResults ? showResults : undefined}
    >
      {event.text}
      <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  ) : (
    event.text
  );
}
