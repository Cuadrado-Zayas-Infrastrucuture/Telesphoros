import { useState } from 'react';
import type { ApiFetch } from '@/lib/api';
import { calendarYears } from '@/lib/usageCalendar';
import type { UsageDaysState } from '@/lib/usageDays';
import { useUsageDays } from '@/hooks/useUsageDays';
import { SettingsSection } from '@/components/settings/SettingsSection';
import { Label } from '@/components/ui/Label';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { UsageCalendarState } from './UsageCalendarState';

/**
 * Reports uploaded per Puerto Rico day of one calendar year (specs/028-usage-heatmap), below the monthly figures. This year comes from the page
 * (`current`, specs/060 D5), which shares it with the month cards; another year is loaded here. A failure here leaves the rest of the Usage page
 * as it is. The picker stays while another year loads.
 */
export function UsageCalendar({ apiFetch, current, onRetryCurrent }: { apiFetch: ApiFetch; current: UsageDaysState; onRetryCurrent: () => void }) {
  const [request, setRequest] = useState<{ year?: number; attempt: number }>({ attempt: 0 });
  const thisYear = current.state === 'ready' ? current.days.year : undefined;
  const showCurrent = request.year === undefined || request.year === thisYear;
  const other = useUsageDays(apiFetch, showCurrent ? null : (request.year ?? null), request.attempt);
  const shown = showCurrent ? current : other;
  // The picker's years run from the organization's first year to this one, the same in every year's reply.
  const known = [current, other].find((read) => read.state === 'ready');
  const years = known?.state === 'ready' ? calendarYears(known.days) : null;

  return (
    <SettingsSection id="usage-calendar" title="Reports uploaded per day" description="One calendar year in Puerto Rico time. Darker days had more uploads.">
      <div className="flex flex-col gap-4">
        {years && years.length > 1 && (
          <div className="flex items-center gap-3">
            <Label htmlFor="usage-calendar-year">Year</Label>
            <NativeSelect
              id="usage-calendar-year"
              className="w-32"
              value={request.year ?? years[0]}
              onChange={(event) => setRequest((current) => ({ year: Number(event.target.value), attempt: current.attempt }))}
            >
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <UsageCalendarState loaded={shown} onRetry={showCurrent ? onRetryCurrent : () => setRequest((current) => ({ ...current, attempt: current.attempt + 1 }))} />
      </div>
    </SettingsSection>
  );
}
