import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Printer } from 'lucide-react';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { drugName } from '@/lib/genomicProfileDrugs';
import { awaitingLine, PROFILE_WORDS } from '@/lib/genomicProfileWords';
import { formatPatientWalletText, formatWalletGeneLine } from '@/lib/pgxExportText';
import { PGX_EXPORT_WORDS } from '@/lib/pgxExportWords';
import { checkWordLabel } from '@/lib/resultStatus';

const COPY_FEEDBACK_MS = 1800;

/**
 * Spec 060: printable, plain-language Patient PGx Wallet Card rendered strictly from `GenomicProfileDto`.
 * Preserves clinician-review flags on conflicting/held genes and medications, never uses reassuring words,
 * and offers one-click copy and browser print actions.
 */
export function PatientPgxWalletCard({ profile }: { profile: GenomicProfileDto }) {
  const id = useId();
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const flaggedMeds = profile.medications.filter((med) => med.word === 'review' || med.word === 'held');
  const awaiting = awaitingLine(profile.awaitingLinkReview.length);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatPatientWalletText(profile));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <article aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-divider pb-2">
        <div className="flex flex-col gap-0.5">
          <h4 id={`${id}-title`} className="text-sm font-semibold text-foreground">
            {PGX_EXPORT_WORDS.walletHeading}
          </h4>
          <p className="text-xs text-muted-foreground">{PGX_EXPORT_WORDS.walletBanner}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void handleCopy()}>
            {copyState === 'copied' ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            {copyState === 'copied' ? PGX_EXPORT_WORDS.copied : copyState === 'failed' ? PGX_EXPORT_WORDS.copyFailed : PGX_EXPORT_WORDS.copyWallet}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {PGX_EXPORT_WORDS.printWallet}
          </Button>
        </div>
      </div>

      <span role="status" className="sr-only">
        {copyState === 'copied' ? PGX_EXPORT_WORDS.walletCopiedAnnouncement : copyState === 'failed' ? PGX_EXPORT_WORDS.walletCopyFailedAnnouncement : ''}
      </span>

      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold text-muted-foreground">{PGX_EXPORT_WORDS.walletGenesHeading}</p>
        {profile.genes.length === 0 ? (
          <p className="text-xs text-muted-foreground">{PROFILE_WORDS.noGenes}</p>
        ) : (
          <ul className="flex flex-col gap-1 pl-4 text-xs">
            {profile.genes.map((gene) => (
              <li key={gene.gene} className="list-disc text-foreground">
                {formatWalletGeneLine(gene)}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-1.5 border-t border-divider pt-2">
        <p className="text-xs font-semibold text-muted-foreground">{PGX_EXPORT_WORDS.walletMedsHeading}</p>
        {flaggedMeds.length === 0 ? (
          <p className="text-xs text-muted-foreground">{PGX_EXPORT_WORDS.walletNoFlaggedMeds}</p>
        ) : (
          <ul className="flex flex-col gap-1 pl-4 text-xs">
            {flaggedMeds.map((med) => (
              <li key={med.rxcui} className="list-disc text-foreground">
                <span className="font-medium">{med.name ?? drugName(med.rxcui) ?? med.rxcui}</span> <span className="text-muted-foreground">({checkWordLabel(med)})</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {awaiting && <p className="rounded-md bg-warning-surface px-3 py-2 text-xs text-foreground">{awaiting}</p>}

      <div className="flex flex-col gap-1 border-t border-divider pt-2 text-xs text-muted-foreground">
        <p className="font-medium text-foreground">{PGX_EXPORT_WORDS.walletAdvice}</p>
        <p>{PGX_EXPORT_WORDS.walletShareNote}</p>
      </div>
    </article>
  );
}
