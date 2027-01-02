import type { ApiFetch } from '@/lib/api';
import { readOperationsKnowledge } from '@/lib/operations';
import { formatCount } from '@/lib/usage';
import { when } from '@/lib/formatWhen';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { OperationsSection } from './OperationsSection';

/**
 * The live knowledge set (workflow item #12 §4c): id, mode, projected-at and counts. Signer names and the signed date are
 * not exposed by the public API, so they are not shown (D-2).
 */
export function KnowledgeSection({ apiFetch }: { apiFetch: ApiFetch }) {
  return (
    <OperationsSection
      id="operations-knowledge"
      title="Live knowledge set"
      description="The knowledge set this server has loaded. Signers are not exposed by the public API."
      apiFetch={apiFetch}
      load={readOperationsKnowledge}
      loadingRows={['Knowledge set', 'Allowlisted genes', 'Loaded genes', 'Therapeutic classes', 'Guidelines', 'Verified cells', 'Held cells', 'Modifiers']}
    >
      {(data) => (
        <dl>
          <SettingsRow label="Knowledge set">{data.knowledgeSet ? data.knowledgeSet.id : 'None loaded.'}</SettingsRow>
          {data.knowledgeSet && (
            <>
              <SettingsRow label="Mode">{data.knowledgeSet.mode === 'production' ? 'Production' : 'Non-production'}</SettingsRow>
              <SettingsRow label="Contains synthetic content">{data.knowledgeSet.containsSynthetic ? 'Yes' : 'No'}</SettingsRow>
              <SettingsRow label="Projected">{data.knowledgeSet.projectedAt ? when(data.knowledgeSet.projectedAt) : 'Not recorded.'}</SettingsRow>
            </>
          )}
          <SettingsRow label="Allowlisted genes">{formatCount(data.counts.allowlistedGenes)}</SettingsRow>
          <SettingsRow label="Loaded genes">{formatCount(data.counts.loadedGenes)}</SettingsRow>
          <SettingsRow label="Therapeutic classes">{formatCount(data.counts.therapeuticClasses)}</SettingsRow>
          <SettingsRow label="Guidelines">{formatCount(data.counts.guidelines)}</SettingsRow>
          <SettingsRow label="Verified cells">{formatCount(data.counts.verifiedCells)}</SettingsRow>
          <SettingsRow label="Held cells">{formatCount(data.counts.heldCells)}</SettingsRow>
          <SettingsRow label="Modifiers">{formatCount(data.counts.modifiers)}</SettingsRow>
        </dl>
      )}
    </OperationsSection>
  );
}
