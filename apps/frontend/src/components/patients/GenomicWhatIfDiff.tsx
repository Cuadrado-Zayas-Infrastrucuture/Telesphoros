import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { GenomicSimulation } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { noticeSourceLine, noticeTerm, WHAT_IF_WORDS } from '@/lib/genomicProfileWords';
import { formatWhatIfBasis } from '@/lib/pgxBasisText';
import { wordLabel } from '@/lib/resultStatus';

const COPY_FEEDBACK_MS = 1800;

/**
 * Spec 064 Slice 2: Before -> In-Scenario modifier notice diff panel for the phenoconversion what-if sandbox. Shows introduced notices in
 * warning amber, removed notices in neutral styling (never green/reassuring), and remaining active notices so clinicians never miss a
 * second active inhibitor or inducer.
 */
export function GenomicWhatIfDiff({ simulation, modifiersLoaded }: { simulation: GenomicSimulation; modifiersLoaded: boolean }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const addedNotices = simulation.geneDiffs.flatMap((diff) => diff.addedNotices.map((notice) => ({ gene: diff.gene, notice })));
  const removedNotices = simulation.geneDiffs.flatMap((diff) => diff.removedNotices.map((notice) => ({ gene: diff.gene, notice })));
  const remainingNotices = simulation.geneDiffs.flatMap((diff) => diff.remainingNotices.map((notice) => ({ gene: diff.gene, notice })));
  const hasAnyNoticeDelta = addedNotices.length > 0 || removedNotices.length > 0;

  const copySummary = async () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(formatWhatIfBasis(simulation, modifiersLoaded));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4">
      {addedNotices.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg bg-warning-surface p-3 text-sm">
          <h4 className="font-semibold text-warning">{WHAT_IF_WORDS.addedSectionHeading}</h4>
          <ul className="flex flex-col gap-2">
            {addedNotices.map(({ gene, notice }) => (
              <li key={`add-${gene}-${notice.medication.rxcui}`} className="flex flex-col gap-0.5">
                <p className="font-medium text-foreground">{noticeTerm(notice.medication.name, notice)}</p>
                <p className="text-xs text-muted-foreground">{noticeSourceLine(notice)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {removedNotices.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-divider bg-surface p-3 text-sm">
          <h4 className="font-semibold text-foreground">{WHAT_IF_WORDS.removedSectionHeading}</h4>
          <p className="text-xs text-muted-foreground">{WHAT_IF_WORDS.removedDisclaimer}</p>
          <ul className="flex flex-col gap-1.5">
            {removedNotices.map(({ gene, notice }) => (
              <li key={`rem-${gene}-${notice.medication.rxcui}`} className="text-foreground">
                {noticeTerm(notice.medication.name, notice)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {remainingNotices.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-warning-surface p-3 text-sm">
          <h4 className="font-semibold text-warning">{WHAT_IF_WORDS.remainingSectionHeading}</h4>
          <ul className="flex flex-col gap-1.5">
            {remainingNotices.map(({ gene, notice }) => (
              <li key={`keep-${gene}-${notice.medication.rxcui}`} className="text-foreground">
                {noticeTerm(notice.medication.name, notice)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!hasAnyNoticeDelta && modifiersLoaded && <p className="text-sm text-muted-foreground">{WHAT_IF_WORDS.noNoticeChanges}</p>}

      {simulation.medicationDiffs.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-divider pt-3 text-sm">
          <h4 className="font-semibold text-foreground">{WHAT_IF_WORDS.medicationsHeading}</h4>
          <ul className="flex flex-col gap-2">
            {simulation.medicationDiffs.map((med) => (
              <li key={`${med.scenarioState}-${med.rxcui}`} className="flex flex-wrap items-center justify-between gap-2 rounded border border-divider bg-surface px-3 py-2">
                <span className="font-medium text-foreground">{med.name ?? med.rxcui}</span>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded border border-divider bg-panel px-2 py-0.5 text-muted-foreground">
                    {med.scenarioState === 'simulated-add' ? WHAT_IF_WORDS.stateAdd : med.scenarioState === 'simulated-stop' ? WHAT_IF_WORDS.stateStop : WHAT_IF_WORDS.stateActive}
                  </span>
                  <span className="font-medium text-foreground">{wordLabel(med.word)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-divider pt-3">
        <Button type="button" variant="outline" size="sm" onClick={copySummary}>
          {copyState === 'copied' ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          {copyState === 'copied' ? WHAT_IF_WORDS.copiedButton : copyState === 'failed' ? WHAT_IF_WORDS.copyFailedButton : WHAT_IF_WORDS.copyButton}
        </Button>
        <span className="sr-only" role="status" aria-live="polite">
          {copyState === 'copied' ? WHAT_IF_WORDS.copiedAnnouncement : copyState === 'failed' ? WHAT_IF_WORDS.copyFailedAnnouncement : ''}
        </span>
      </div>
    </div>
  );
}
