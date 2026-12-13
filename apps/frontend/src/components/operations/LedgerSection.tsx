import type { ApiFetch } from '@/lib/api';
import { readOperationsLedger } from '@/lib/operations';
import { when } from '@/lib/formatWhen';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { OperationsSection } from './OperationsSection';

const READINESS_WORDS = { up: 'Up', verifying: 'Verifying', contained: 'Contained', down: 'Down' } as const;

/**
 * Ledger verification status (workflow item #12 §4d): the last verification the record log earned, from its latest
 * checkpoint. This section never verifies anything itself and never shows a green tick it did not earn.
 */
export function LedgerSection({ apiFetch }: { apiFetch: ApiFetch }) {
  return (
    <OperationsSection
      id="operations-ledger"
      title="Ledger verification"
      description="The record log's last successful verification. Verification itself stays with the pipeline check."
      apiFetch={apiFetch}
      load={readOperationsLedger}
    >
      {(data) =>
        data.state === 'not-available' ? (
          <p className="text-muted-foreground">Ledger verification is not available in this environment.</p>
        ) : (
          <dl>
            <SettingsRow label="Status">{READINESS_WORDS[data.readiness]}</SettingsRow>
            <SettingsRow label="This organization contained">{data.contained ? 'Yes — writes are stopped until the incident is cleared.' : 'No'}</SettingsRow>
            <SettingsRow label="Last verified">{data.lastVerifiedAt ? when(data.lastVerifiedAt) : 'Never verified.'}</SettingsRow>
            {data.mode && <SettingsRow label="Verification mode">{data.mode === 'full' ? 'Full chain' : 'From the previous checkpoint'}</SettingsRow>}
            {data.headSeq && <SettingsRow label="Verified up to sequence">{data.headSeq}</SettingsRow>}
          </dl>
        )
      }
    </OperationsSection>
  );
}
