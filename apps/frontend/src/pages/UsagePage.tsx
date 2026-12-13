import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthProvider';
import { UsageCalendar } from '@/components/usage/UsageCalendar';
import { UsageReportView } from '@/components/usage/UsageReportView';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useUsageDays } from '@/hooks/useUsageDays';
import { previousYearToLoad } from '@/lib/usageCharts';

/**
 * The organization's own activity and storage, for its administrators (specs/011-usage-page). Counts only; nothing clinical. This year's days
 * are read once here and shared by the month cards' trends and the calendar (specs/062 D5); the calendar asks again only for another year.
 */
export default function UsagePage() {
  usePageTitle('Usage');
  const { apiFetch } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [daysAttempt, setDaysAttempt] = useState(0);
  const current = useUsageDays(apiFetch, undefined, daysAttempt);
  const previous = useUsageDays(apiFetch, previousYearToLoad(current), daysAttempt);
  const retryDays = useCallback(() => setDaysAttempt((n) => n + 1), []);

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight tracking-tight">Usage</h1>
        <p className="text-pretty text-muted-foreground">
          Your organization&apos;s activity and storage. Months are in Puerto Rico time. For queues and checks, see{' '}
          <Link to="/operations" className="underline">
            Operations
          </Link>
          .
        </p>
      </div>
      <UsageReportView key={attempt} apiFetch={apiFetch} onRetry={() => setAttempt((n) => n + 1)} days={{ current, previous }} />
      <UsageCalendar apiFetch={apiFetch} current={current} onRetryCurrent={retryDays} />
    </div>
  );
}
