import { Link } from 'react-router-dom';
import type { TimelineEvent } from '@/lib/patientTimeline';
import { cn } from '@/lib/utils';
import { showResults } from './GenomicDecisionControl';

export function TimelineEntry({ event, expanded = false }: { event: TimelineEvent; expanded?: boolean }) {
  return event.href ? (
    <Link
      className={cn('wrap-anywhere underline underline-offset-2', expanded && 'inline-flex min-h-control items-center py-1 text-primary')}
      to={event.href}
      onClick={event.showResults ? showResults : undefined}
    >
      {event.text}
    </Link>
  ) : (
    event.text
  );
}
