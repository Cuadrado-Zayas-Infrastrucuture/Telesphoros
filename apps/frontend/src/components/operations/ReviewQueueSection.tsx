import type { ApiFetch } from '@/lib/api';
import { bucketText, readOperationsReviewQueue } from '@/lib/operations';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { OperationsSection } from './OperationsSection';

/** Review queue counts (workflow item #12 §4a): what is waiting for a reviewer, by type. Counts and ages only. */
export function ReviewQueueSection({ apiFetch }: { apiFetch: ApiFetch }) {
  return (
    <OperationsSection
      id="operations-review-queue"
      title="Review queue"
      description="Reports waiting for a reviewer. These are work states, not clinical urgency."
      apiFetch={apiFetch}
      load={readOperationsReviewQueue}
    >
      {(data) =>
        data.state === 'off' ? (
          <p className="text-muted-foreground">The review queue is not available in this environment.</p>
        ) : (
          <dl>
            <SettingsRow label="Patient links awaiting a decision">{bucketText(data.patientLinks)}</SettingsRow>
            <SettingsRow label="Findings awaiting review">{bucketText(data.findings)}</SettingsRow>
            <SettingsRow label="Ingested receipts awaiting structured entry">{bucketText(data.receiptsAwaitingEntry)}</SettingsRow>
            <SettingsRow label="Quarantined reports">{data.quarantine ? bucketText(data.quarantine) : 'Not available in this environment.'}</SettingsRow>
          </dl>
        )
      }
    </OperationsSection>
  );
}
