import { useEffect, useState } from 'react';
import type { OperationsMedicationListReviewDto } from '@telesphoros/shared-types';
import type { ApiFetch } from '@/lib/api';
import { OperationsLoadError, readMedicationListReview, recordMedicationListReview } from '@/lib/operations';
import { formatCount } from '@/lib/usage';
import { when } from '@/lib/formatWhen';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsSection } from '@/components/settings/SettingsSection';
import { Button } from '@/components/ui/Button';

type Loaded = { state: 'loading' } | { state: 'failed'; message: string } | { state: 'ready'; data: OperationsMedicationListReviewDto; readAt: Date };

/**
 * Medication-list review cadence (workflow item #12 §4e, issue #246): the last recorded run, the next due date from the
 * fixed cadence (second Tuesday, 09:00 Puerto Rico time), and the one write on this page — recording a run, which any
 * administrator may do (D-4). The record is about the list, never about a patient's medications.
 */
export function MedicationListReviewSection({ apiFetch }: { apiFetch: ApiFetch }) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [recording, setRecording] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readMedicationListReview(apiFetch, controller.signal).then(
      (data) => setLoaded({ state: 'ready', data, readAt: new Date() }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ state: 'failed', message: error instanceof OperationsLoadError ? error.message : 'This section could not be loaded. Please retry.' });
      },
    );
    return () => controller.abort();
  }, [apiFetch, attempt]);

  const record = async () => {
    setRecording(true);
    setRecordError(null);
    try {
      const data = await recordMedicationListReview(apiFetch);
      setLoaded({ state: 'ready', data, readAt: new Date() });
    } catch (error) {
      setRecordError(error instanceof OperationsLoadError ? error.message : 'The review run could not be recorded. Please retry.');
    } finally {
      setRecording(false);
    }
  };

  return (
    <SettingsSection
      id="operations-medication-list-review"
      title="Medication-list review"
      description="The monthly review of the verified medication list, due the second Tuesday at 9:00 AM Puerto Rico time."
    >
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
          <dl>
            <SettingsRow label="Last recorded run">
              {loaded.data.lastRun
                ? `${when(loaded.data.lastRun.recordedAt)} · ${formatCount(loaded.data.lastRun.ingredientCount)} ingredients · list ${loaded.data.lastRun.listVersion.slice(0, 12)}…`
                : 'No medication-list review recorded.'}
            </SettingsRow>
            {loaded.data.lastRun && <SettingsRow label="Recorded by">{loaded.data.lastRun.recordedBy}</SettingsRow>}
            <SettingsRow label="Next due">{when(loaded.data.nextDueAt)}</SettingsRow>
            <SettingsRow label="Overdue">{loaded.data.overdue ? 'Yes — no run recorded since the last due date.' : 'No'}</SettingsRow>
            <SettingsRow label="Current list">
              {loaded.data.currentList
                ? `${formatCount(loaded.data.currentList.ingredientCount)} ingredients · list ${loaded.data.currentList.version.slice(0, 12)}…`
                : 'No verified list installed.'}
            </SettingsRow>
          </dl>
          {recordError && <p role="alert">{recordError}</p>}
          <div>
            <Button variant="outline" className="text-sm" disabled={recording || loaded.data.currentList === null} onClick={() => void record()}>
              {recording ? 'Recording…' : 'Record a review run now'}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">Read {when(loaded.readAt.toISOString())}.</p>
        </div>
      )}
    </SettingsSection>
  );
}
