import { useEffect, useState, type ReactNode } from 'react';
import type { ApiFetch } from '@/lib/api';
import { OperationsLoadError } from '@/lib/operations';
import { when } from '@/lib/formatWhen';
import { SettingsSection } from '@/components/settings/SettingsSection';
import { Button } from '@/components/ui/Button';

type Loaded<T> = { state: 'loading' } | { state: 'failed'; message: string } | { state: 'ready'; data: T; readAt: Date };

/**
 * One operations section with its own read and its own failure state (workflow item #12): a failed section says so and
 * offers its own retry, and never looks like "nothing to show". A ready section shows when it was read, so an
 * administrator can tell how fresh the counts are.
 */
export function OperationsSection<T>({
  id,
  title,
  description,
  apiFetch,
  load,
  children,
}: {
  id: string;
  title: string;
  description: string;
  apiFetch: ApiFetch;
  load: (apiFetch: ApiFetch, signal: AbortSignal) => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    load(apiFetch, controller.signal).then(
      (data) => setLoaded({ state: 'ready', data, readAt: new Date() }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ state: 'failed', message: error instanceof OperationsLoadError ? error.message : 'This section could not be loaded. Please retry.' });
      },
    );
    return () => controller.abort();
  }, [apiFetch, load, attempt]);

  return (
    <SettingsSection id={id} title={title} description={description}>
      {loaded.state === 'loading' && (
        <p role="status" className="text-muted-foreground">
          Loading…
        </p>
      )}
      {loaded.state === 'failed' && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert">{loaded.message}</p>
          <Button
            variant="outline"
            className="text-sm"
            onClick={() => {
              setLoaded({ state: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {loaded.state === 'ready' && (
        <div className="flex flex-col gap-3">
          {children(loaded.data)}
          <p className="text-sm text-muted-foreground">Read {when(loaded.readAt.toISOString())}.</p>
        </div>
      )}
    </SettingsSection>
  );
}
