import { Link } from 'react-router-dom';
import { useFollowups } from '@/hooks/useFollowups';
import { PATIENT_PAGE_WORDS } from '@/lib/words/patient';
import { useWords } from '@/lib/words/screens';

/**
 * Above the tabs, only when there is something to say: a follow-up past its date, or that the follow-ups could not be read, so an overdue one never
 * waits unseen in another tab. It links to the follow-ups, where the work is done.
 */
export function PatientOverdueFollowups({ patientId }: { patientId: string }) {
  const words = useWords(PATIENT_PAGE_WORDS);
  const { data, error } = useFollowups(patientId);
  const overdue = data?.counts.overdue ?? 0;
  if (!error && overdue === 0) return null;
  return (
    <p role="status" className="text-sm">
      <span className="text-warning">{error ? words.followupsUnread : words.followupsOverdue(overdue)}</span>{' '}
      <Link to="#followups" className="inline-flex min-h-control items-center font-medium text-primary underline-offset-2 hover:underline">
        {words.openFollowups}
      </Link>
    </p>
  );
}
