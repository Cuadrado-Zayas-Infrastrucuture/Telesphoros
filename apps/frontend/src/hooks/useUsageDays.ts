import { useEffect, useState } from 'react';
import type { ApiFetch } from '@/lib/api';
import { UsageLoadError } from '@/lib/usage';
import { loadUsageDays, type UsageDaysState } from '@/lib/usageDays';

const IDLE: UsageDaysState = { state: 'idle' };
const LOADING: UsageDaysState = { state: 'loading' };

/**
 * One year of `GET /usage/days` (specs/028-usage-heatmap), held in the caller's state so it goes when the page unmounts (specs/060 D5: no
 * module-level cache, which would outlive a sign-out). `undefined` asks for this Puerto Rico year, `null` asks for nothing. A new year or a new
 * `attempt` starts again from loading.
 */
export function useUsageDays(apiFetch: ApiFetch, year: number | null | undefined, attempt: number): UsageDaysState {
  const key = year === null ? null : `${year ?? 'current'}:${attempt}`;
  const [held, setHeld] = useState<{ key: string | null; read: UsageDaysState }>({ key, read: key === null ? IDLE : LOADING });
  let current = held;
  if (held.key !== key) {
    // A new request: drop the old answer during render, so no frame shows it under the new year.
    current = { key, read: key === null ? IDLE : LOADING };
    setHeld(current);
  }

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    loadUsageDays(apiFetch, year ?? undefined, controller.signal).then(
      (report) => {
        if (!controller.signal.aborted) setHeld({ key, read: report });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setHeld({ key, read: { state: 'failed', message: error instanceof UsageLoadError ? error.message : 'The calendar could not be loaded. Please retry.' } });
      },
    );
    return () => controller.abort();
  }, [apiFetch, key, year]);

  return current.read;
}
