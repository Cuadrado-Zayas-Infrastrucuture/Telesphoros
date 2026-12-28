import type { ApiFetch } from '@/lib/api';
import { bucketText, readOperationsDispositions } from '@/lib/operations';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { OperationsSection } from './OperationsSection';

/** Evaluation dispositions with ages (workflow item #12 §4b): current evaluations by work state. Counts and ages only. */
export function DispositionsSection({ apiFetch }: { apiFetch: ApiFetch }) {
  return (
    <OperationsSection
      id="operations-dispositions"
      title="Evaluation dispositions"
      description="Current evaluations by work state. Held, abstained and no-guideline are work states, not clinical urgency."
      apiFetch={apiFetch}
      load={readOperationsDispositions}
    >
      {(data) =>
        data.state === 'off' ? (
          <p className="text-muted-foreground">Evaluation dispositions are not available in this environment.</p>
        ) : (
          <dl>
            <SettingsRow label="Held evaluations">{bucketText(data.held)}</SettingsRow>
            {data.heldResults && <SettingsRow label="Held results">{bucketText(data.heldResults)}</SettingsRow>}
            <SettingsRow label="Abstained results">{bucketText(data.abstainedResults)}</SettingsRow>
            <SettingsRow label="Results with no guideline">{bucketText(data.noGuidelineResults)}</SettingsRow>
            <SettingsRow label="Evaluations under earlier guidelines">{bucketText(data.staleKnowledge)}</SettingsRow>
          </dl>
        )
      }
    </OperationsSection>
  );
}
