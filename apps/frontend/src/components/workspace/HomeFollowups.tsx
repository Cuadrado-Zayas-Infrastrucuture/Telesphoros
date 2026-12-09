import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { drugPresentation, type FollowupInboxFilters } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { useFollowups } from '@/hooks/useFollowups';

const MINE: FollowupInboxFilters = { assignment: 'mine', status: 'all' };
/** The filters this section's links carry back to the inbox, so the way back keeps them. */
const FROM_FOLLOWUPS = encodeURIComponent(new URLSearchParams({ assignment: 'mine', status: 'all' }).toString());
/** A home is a starting point, not the list: the full inbox, with its filters, is in the sidebar. */
const SHOWN = 3;
const DUE_WORDS = { overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', closed: 'Closed' } as const;

/**
 * The worklist's follow-ups (specs/038 D19, spec 049 section 3; it moved there from the chat's welcome): the open follow-ups assigned to the
 * person signed in, from the same read the Follow-ups inbox uses. Each row names the patient and the medication, says when the reminder
 * is due and in which timezone, and opens that follow-up. "Overdue" is about the reminder's date, and the section says so.
 */
export function HomeFollowups({ onSettled }: { onSettled?: () => void }) {
  const { data, error, reload } = useFollowups(undefined, undefined, MINE);
  // Tells the page once this section has its final height (rows, the empty sentence or the failure), so what sits below can be shown.
  const settled = Boolean(data || error);
  useEffect(() => {
    if (settled) onSettled?.();
  }, [settled, onSettled]);
  const shown = data?.items.slice(0, SHOWN) ?? [];
  const more = (data?.items.length ?? 0) - shown.length;
  return (
    <section aria-label="Follow-ups assigned to you" className="flex w-full flex-col gap-2 text-sm">
      <h2 className="font-medium">Follow-ups assigned to you</h2>
      {error ? (
        <>
          <p>Follow-ups could not be loaded.</p>
          <Button variant="outline" size="sm" className="self-start" onClick={reload}>
            Retry follow-ups
          </Button>
        </>
      ) : !data ? (
        <p className="text-muted-foreground">Loading follow-ups…</p>
      ) : data.items.length === 0 ? (
        <p className="text-muted-foreground">No open follow-ups are assigned to you.</p>
      ) : (
        <>
          <ul className="divide-y divide-divider">
            {shown.map((entry) => {
              const drug = drugPresentation({ name: entry.medicationName });
              return (
                <li key={entry.id} className="flex flex-col py-1">
                  <Link
                    className="inline-flex min-h-control items-center font-medium underline-offset-2 wrap-anywhere hover:underline"
                    to={`/patients/${entry.patientId}?followup=${entry.threadId}&fromFollowups=${FROM_FOLLOWUPS}#followups`}
                    aria-label={`Open follow-up for ${entry.patientLabel}, ${drug.ariaLabel}`}
                  >
                    {/* One element: a flex container drops the space at the start of a bare text run, which printed "CODE· drug". */}
                    <span className="min-w-0">
                      <span className="slashed-zero">{entry.patientLabel}</span> · {drug.displayName}
                    </span>
                  </Link>
                  <p className={entry.dueState === 'overdue' ? 'text-warning' : 'text-muted-foreground'}>
                    {DUE_WORDS[entry.dueState]} · {entry.next?.date} ({entry.next?.timezone})
                  </p>
                </li>
              );
            })}
          </ul>
          {(more > 0 || data.hasMore) && (
            <p className="text-muted-foreground">More follow-ups are available. Open “Follow-ups” in the sidebar to view the full list and filters.</p>
          )}
          {shown.some((entry) => entry.dueState === 'overdue') && (
            <p className="text-xs text-muted-foreground">Overdue means the reminder date has passed. It does not indicate the level of clinical urgency.</p>
          )}
        </>
      )}
    </section>
  );
}
