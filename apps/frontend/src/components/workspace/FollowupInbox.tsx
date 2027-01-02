import { ContentSkeleton } from '@/components/ui/ContentSkeleton';
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { FollowupForm } from '@/components/patients/FollowupForm';
import { FollowupResponseSummary } from './FollowupResponseSummary';
import { TreatmentEpisodeSummaryPanel } from './TreatmentEpisodeSummaryPanel';
import { FollowupClosureNotices } from './FollowupClosureNotices';
import { useFollowups } from '@/hooks/useFollowups';
import { drugPresentation, followupInboxFiltersSchema, type FollowupInboxFilters } from '@telesphoros/shared-types';
import { clinicianLabel } from '@/lib/clinicianLabel';
const allFilters: FollowupInboxFilters = { assignment: 'all', status: 'all' };
/** The clinic's follow-ups: filters, totals, recorded responses and the list. The body of the Follow-ups page (specs/041 C2). */
export function FollowupInbox() {
  const location = useLocation();
  const { roles } = useAuth();
  // The filters the link back here carried, if they parse; otherwise the whole clinic, unfiltered.
  const initialFilters = useMemo(() => {
    const parsed = followupInboxFiltersSchema.safeParse(Object.fromEntries(new URLSearchParams(location.search)));
    return parsed.success ? parsed.data : allFilters;
  }, [location.search]);
  const [showSummary, setShowSummary] = useState(false);
  const [showEpisodeSummary, setShowEpisodeSummary] = useState(false);
  const [filters, setFilters] = useState(initialFilters);
  const [documenting, setDocumenting] = useState<string | null>(null);
  const canDocument = roles.includes('clinician');
  const fromFollowups = new URLSearchParams({ assignment: filters.assignment, status: filters.status }).toString();
  const { data, error, loading, reload, page, go } = useFollowups(undefined, undefined, filters);
  const filtered = filters.assignment !== 'all' || filters.status !== 'all';
  const select = (next: FollowupInboxFilters) => {
    go(1);
    setFilters(next);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Clinic follow-ups. Dates use each reminder’s recorded timezone. Counts and recorded responses cover the whole clinic.</p>
      <FollowupClosureNotices />
      <div>
        <Button
          variant="outline"
          className="w-full justify-between"
          aria-expanded={showSummary}
          aria-controls="followup-response-summary"
          onClick={() => setShowSummary((value) => !value)}
        >
          Recorded treatment responses <span aria-hidden="true">{showSummary ? '−' : '+'}</span>
        </Button>
        {showSummary && <FollowupResponseSummary />}
      </div>
      <div>
        <Button
          variant="outline"
          className="w-full justify-between"
          aria-expanded={showEpisodeSummary}
          aria-controls="treatment-episode-summary"
          onClick={() => setShowEpisodeSummary((value) => !value)}
        >
          Treatment episode outcomes <span aria-hidden="true">{showEpisodeSummary ? '−' : '+'}</span>
        </Button>
        {showEpisodeSummary && <TreatmentEpisodeSummaryPanel />}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Assignment
          <select
            className="min-h-control w-full rounded-md border border-input bg-background px-3 text-foreground"
            value={filters.assignment}
            onChange={(event) => select({ ...filters, assignment: event.target.value as FollowupInboxFilters['assignment'] })}
          >
            <option value="all">All clinicians</option>
            <option value="mine">Assigned to me</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Reminder status
          <select
            className="min-h-control w-full rounded-md border border-input bg-background px-3 text-foreground"
            value={filters.status}
            onChange={(event) => select({ ...filters, status: event.target.value as FollowupInboxFilters['status'] })}
          >
            <option value="all">All open reminders</option>
            <option value="overdue">Overdue</option>
            <option value="today">Due today</option>
            <option value="upcoming">Upcoming</option>
            <option value="reassignment">Needs reassignment</option>
          </select>
        </label>
      </div>
      {filtered && (
        <Button variant="ghost" className="self-start" onClick={() => select(allFilters)}>
          Clear filters
        </Button>
      )}
      {error ? (
        <>
          <p role="alert">Follow-ups could not be loaded. Counts are unavailable.</p>
          <Button variant="outline" onClick={reload}>
            Retry follow-ups
          </Button>
        </>
      ) : !data ? (
        <ContentSkeleton label="Loading follow-ups…" variant="action" />
      ) : (
        <>
          <p>
            Clinic totals: {data.counts.overdue} overdue · {data.counts.today} due today · {data.counts.upcoming} upcoming
          </p>
          {data.counts.unassigned > 0 && <p className="text-warning">{data.counts.unassigned} need reassignment.</p>}
          {data.items.length === 0 ? (
            <p role="status">{filtered ? 'No matching follow-ups. Try another filter or clear filters.' : 'No open follow-ups.'}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.items.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1 py-3">
                  <Link
                    className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 hover:underline"
                    to={`/patients/${entry.patientId}#followups`}
                    aria-label={`${entry.patientLabel} · ${entry.medicationName}`}
                  >
                    {/* One element: a flex container drops the space at the start of a bare text run, which printed "CODE· drug". */}
                    <span className="min-w-0 wrap-anywhere">
                      <span className="slashed-zero">{entry.patientLabel}</span> · {drugPresentation({ name: entry.medicationName }).displayName}
                    </span>
                  </Link>
                  <Button asChild size="sm" variant="outline" className="self-start">
                    <Link
                      to={`/patients/${entry.patientId}?followup=${entry.threadId}&fromFollowups=${encodeURIComponent(fromFollowups)}#followups`}
                      aria-label={`Open follow-up for ${entry.patientLabel}`}
                    >
                      Open follow-up
                    </Link>
                  </Button>
                  {canDocument && entry.next && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="self-start"
                      aria-expanded={documenting === entry.id}
                      // The name follows the visible text: a fixed label would still read "Document follow-up" after the button turns into "Close document form".
                      aria-label={documenting === entry.id ? 'Close document form' : `Document follow-up for ${entry.patientLabel}`}
                      onClick={() => setDocumenting(documenting === entry.id ? null : entry.id)}
                    >
                      {documenting === entry.id ? 'Close document form' : 'Document follow-up'}
                    </Button>
                  )}
                  {documenting === entry.id && (
                    <FollowupForm
                      patientId={entry.patientId}
                      action="document"
                      entry={entry}
                      onClose={() => setDocumenting(null)}
                      onSaved={() => {
                        setDocumenting(null);
                        reload();
                      }}
                    />
                  )}
                  <p className={entry.dueState === 'overdue' ? 'text-sm text-warning' : 'text-sm'}>
                    {entry.dueState === 'today' ? 'Due today' : entry.dueState === 'overdue' ? 'Overdue' : 'Upcoming'} · {entry.next?.date} ({entry.next?.timezone})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {entry.needsReassignment
                      ? 'Needs reassignment'
                      : entry.next?.assignee === data.currentActor
                        ? 'Assigned to me'
                        : `Assigned to ${clinicianLabel(entry.next?.assignee)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {(page > 1 || data.hasMore) && (
            <div className="flex gap-2">
              <Button variant="outline" disabled={loading || page === 1} onClick={() => go(page - 1)}>
                Previous
              </Button>
              <Button variant="outline" disabled={loading || !data.hasMore} onClick={() => go(page + 1)}>
                More follow-ups
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
