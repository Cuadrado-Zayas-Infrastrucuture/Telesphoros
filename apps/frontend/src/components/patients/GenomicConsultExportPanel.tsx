import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { PatientPgxWalletCard } from '@/components/patients/PatientPgxWalletCard';
import { Button } from '@/components/ui/Button';
import { formatSbarConsultSummary } from '@/lib/pgxExportText';
import { PGX_EXPORT_WORDS } from '@/lib/pgxExportWords';

const COPY_FEEDBACK_MS = 1800;

/**
 * Spec 060: read-only collapsible panel presenting both the deterministic Prescriber SBAR Consult Summary
 * (paste-ready EHR text with one-click copy) and the printable `PatientPgxWalletCard`.
 */
export function GenomicConsultExportPanel({ profile, onClose }: { profile: GenomicProfileDto; onClose: () => void }) {
  const id = useId();
  const sbarText = useMemo(() => formatSbarConsultSummary(profile), [profile]);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const handleCopySbar = async () => {
    try {
      await navigator.clipboard.writeText(sbarText);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <div aria-labelledby={`${id}-heading`} className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 id={`${id}-heading`} className="text-base font-semibold text-foreground">
            {PGX_EXPORT_WORDS.panelHeading}
          </h3>
          <p className="text-xs text-muted-foreground">{PGX_EXPORT_WORDS.panelIntro}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {PGX_EXPORT_WORDS.closeButton}
        </Button>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 id={`${id}-sbar-heading`} className="text-sm font-semibold text-foreground">
            {PGX_EXPORT_WORDS.sbarHeading}
          </h4>
          <Button type="button" size="sm" variant="outline" onClick={() => void handleCopySbar()}>
            {copyState === 'copied' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copyState === 'copied' ? PGX_EXPORT_WORDS.copied : copyState === 'failed' ? PGX_EXPORT_WORDS.copyFailed : PGX_EXPORT_WORDS.copySbar}
          </Button>
        </div>
        <span role="status" className="sr-only">
          {copyState === 'copied' ? PGX_EXPORT_WORDS.sbarCopiedAnnouncement : copyState === 'failed' ? PGX_EXPORT_WORDS.sbarCopyFailedAnnouncement : ''}
        </span>
        <pre
          tabIndex={0}
          role="region"
          aria-labelledby={`${id}-sbar-heading`}
          className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-divider bg-panel p-3 font-mono text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {sbarText}
        </pre>
      </div>

      <PatientPgxWalletCard profile={profile} />
    </div>
  );
}
