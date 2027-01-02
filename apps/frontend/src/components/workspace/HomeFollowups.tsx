import { Link } from 'react-router-dom';
import { drugPresentation, type FollowupInboxFilters } from '@telesphoros/shared-types';
import { HomeFailure } from '@/components/workspace/HomeFailure';
import { HomeRow } from '@/components/workspace/HomeRow';
import { CalendarDays } from 'lucide-react';
import { HomeLoading } from './HomeLoading';
import { HomeSection } from '@/components/workspace/HomeSection';
import { useFollowups } from '@/hooks/useFollowups';
import { onDate } from '@/lib/formatWhen';

const MINE: FollowupInboxFilters = { assignment: 'mine', status: 'all' };
/** The filters this section's links carry back to the inbox, so the way back keeps them. */
const FROM_FOLLOWUPS = encodeURIComponent(new URLSearchParams({ assignment: 'mine', status: 'all' }).toString());
/** Home is a starting point, not the list: the full inbox, with its filters, is one link away. */
const SHOWN = 5;
const DUE_WORDS = { overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', closed: 'Closed' } as const;

/**
 * The follow-ups assigned to the person signed in (specs/038 D19, spec 049 section 3), from the same read the Follow-ups inbox uses. Each row
 * says who, which medication and when the reminder is due, and opens that follow-up, where its time zone is. "Overdue" is about the reminder's
 * date, and the section says so. The way to every follow-up stays in each state: the side menu does not list it (spec 066 CW-D6).
 */
export function HomeFollowups() {
  const { data, error, reload } = useFollowups(undefined, undefined, MINE);
  const shown = data?.items.slice(0, SHOWN) ?? [];
  return (
    <HomeSection
      icon={CalendarDays}
      name="Follow-ups assigned to you"
      action={
        <Link className="inline-flex min-h-control items-center text-primary underline-offset-2 hover:underline" to="/follow-ups">
          All follow-ups
        </Link>
      }
    >
      {error ? (
        <HomeFailure retry="Retry follow-ups" onRetry={reload}>
          Follow-ups could not be loaded.
        </HomeFailure>
      ) : !data ? (
        <HomeLoading label="Loading follow-ups…" />
      ) : data.items.length === 0 ? (
        <p className="text-muted-foreground">No open follow-ups are assigned to you.</p>
      ) : (
        <>
          <ul className="patient-reveal divide-y divide-divider">
            {shown.map((entry) => {
              const drug = drugPresentation({ name: entry.medicationName });
              const due = entry.next ? `${DUE_WORDS[entry.dueState]}, ${onDate(entry.next.date)}` : DUE_WORDS[entry.dueState];
              return (
                <HomeRow
                  key={entry.id}
                  to={`/patients/${entry.patientId}?followup=${entry.threadId}&fromFollowups=${FROM_FOLLOWUPS}#followups`}
                  label={`${entry.patientLabel} Follow up on ${drug.ariaLabel} ${due}`}
                  who={entry.patientLabel}
                  what={
                    <>
                      Follow up on <span>{drug.displayName}</span>
                    </>
                  }
                  detail={due}
                  warn={entry.dueState === 'overdue'}
                />
              );
            })}
          </ul>
          {shown.some((entry) => entry.dueState === 'overdue') && (
            <p className="text-xs text-muted-foreground">Overdue means the reminder date has passed. It does not indicate the level of clinical urgency.</p>
          )}
        </>
      )}
    </HomeSection>
  );
}
