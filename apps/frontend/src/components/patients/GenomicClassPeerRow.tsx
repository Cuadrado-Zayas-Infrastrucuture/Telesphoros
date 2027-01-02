import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { GenomicCheckWord, GenomicClassPeer, GenomicGene } from '@telesphoros/shared-types';
import { GenomicCandidateNotices } from '@/components/patients/GenomicCandidateNotices';
import { GenomicCheckLayerOne } from '@/components/patients/GenomicCheckLayerOne';
import { GenomicContextNotices } from '@/components/patients/GenomicContextNotices';
import { GenomicNoticeEvidence } from '@/components/patients/GenomicNoticeEvidence';
import { GenomicResultLayers } from '@/components/patients/GenomicResultLayers';
import { GlossaryTerm } from '@/components/patients/GlossaryTerm';
import { SIGNED_ASSESSMENT_SCOPE, SignedKnowledgeLabel, usesSignedKnowledge } from '@/components/SignedKnowledgeLabel';
import { Button } from '@/components/ui/Button';
import { checkSentence, CLASS_MATRIX_WORDS, LIST_WORDS, conflictLine, geneValue, noticeEvidenceOf, PROFILE_WORDS } from '@/lib/genomicProfileWords';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';
import { formatCheckBasis } from '@/lib/pgxBasisText';
import { checkWordLabel, showsWording } from '@/lib/resultStatus';

const WORD_TONE: Readonly<Record<GenomicCheckWord, string>> = {
  review: 'text-primary',
  held: 'text-warning',
  'no-recommendation': '',
  'no-guideline-loaded': '',
};

const COPY_FEEDBACK_MS = 1800;

/**
 * Spec 056 Slice 3: one peer drug comparison row inside `By clinical class`. Displays stored CPIC guidance (or explicit `Not evaluated in
 * stored reports`), gene basis / `Not tested` gaps, Spec 045 context/candidate modifier notices, expandable evidence, and clipboard copy.
 */
export function GenomicClassPeerRow({
  peer,
  genes,
  modifiersLoaded,
  comparison = false,
}: {
  peer: GenomicClassPeer;
  genes: readonly GenomicGene[];
  modifiersLoaded: boolean;
  comparison?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const check = peer.check;
  const sentence = check ? checkSentence(check) : null;
  const conflict = check ? conflictLine(check, genes) : null;
  const signed = check ? check.results.some((result) => usesSignedKnowledge({ scope: result.scope ?? null })) : false;
  // C2: a peer with no guidance gets the same border treatment in a neutral tone, not no border.
  const accent = check?.word === 'review' ? 'border-l-4 border-l-primary' : check?.word === 'held' ? 'border-l-4 border-l-warning' : check ? 'border-l-4 border-l-border' : '';
  const notices = check ? noticeEvidenceOf({ contextNotices: check.contextNotices, candidateNotices: peer.candidateNotices }, peer.displayName) : [];
  const hasModifierNotice = Boolean(check?.contextNotices?.length || peer.candidateNotices?.length);

  const copyBasis = async () => {
    if (!check) return;
    if (resetTimer.current) clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(formatCheckBasis(check, peer.displayName, genes));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <li className="list-none">
      <article aria-labelledby={`${id}-name`} className={comparison ? 'flex flex-col gap-1.5 pt-1' : `flex flex-col gap-3 rounded-lg border border-border bg-panel p-4 ${accent}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={comparison ? 'sr-only' : 'flex flex-wrap items-center gap-2'}>
            <h4 id={`${id}-name`} className="text-base font-semibold wrap-anywhere">
              {peer.displayName}
            </h4>
            <span className={peer.isActiveMedication ? 'text-sm font-medium text-primary' : 'text-sm text-muted-foreground'}>
              {peer.isActiveMedication ? CLASS_MATRIX_WORDS.currentBadge : CLASS_MATRIX_WORDS.peerBadge}
            </span>
          </div>
          {signed && <SignedKnowledgeLabel evaluation={{ scope: SIGNED_ASSESSMENT_SCOPE }} />}
        </div>

        <div className={comparison ? 'grid gap-1.5' : 'grid gap-3 md:grid-cols-3'}>
          <div className="flex flex-col gap-1.5 text-sm">
            {!comparison && <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{CLASS_MATRIX_WORDS.statusHeading}</p>}
            {check ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <p className={`font-semibold ${WORD_TONE[check.word]}`}>
                    <GlossaryTerm text={checkWordLabel(check)} />
                  </p>
                  {check.word === 'held' && (
                    <button
                      type="button"
                      onClick={() => requestOpenHelp('held-results')}
                      aria-label={`Learn why ${peer.displayName} is held`}
                      className="inline-flex min-h-control items-center text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    >
                      {HELP_WORDS.learnWhy}
                    </button>
                  )}
                </div>
                {check.word !== 'held' && check.results.some((r) => r.outcome === 'held') && <p className="font-medium text-warning">{LIST_WORDS.alsoHeld}.</p>}
                {sentence && (
                  <p className="text-foreground">
                    {sentence.message}
                    {sentence.nextStep && ` ${sentence.nextStep}`}
                  </p>
                )}
                {check.results.filter(showsWording).map((result) => (
                  <GenomicCheckLayerOne key={result.resultId} result={result} genes={genes} />
                ))}
                {conflict && <p className="font-medium text-warning">{conflict}</p>}
                {check.knowledgeChanged && <p className="font-medium text-warning">{PROFILE_WORDS.knowledgeChanged}</p>}
              </>
            ) : (
              <>
                <p className={comparison ? 'font-semibold text-warning' : 'font-medium text-muted-foreground'}>{CLASS_MATRIX_WORDS.notEvaluated}</p>
                <p className="text-muted-foreground">{comparison ? 'Check this drug by RxNorm code before prescribing.' : CLASS_MATRIX_WORDS.notEvaluatedDetail}</p>
              </>
            )}
          </div>

          <div className="flex flex-col gap-1.5 text-sm">
            {!comparison && <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{CLASS_MATRIX_WORDS.genesHeading}</p>}
            {peer.genes.length === 0 ? (
              <p className="text-muted-foreground">{CLASS_MATRIX_WORDS.noListedGenes}</p>
            ) : (
              <ul className={comparison ? 'flex flex-wrap gap-x-4 gap-y-1' : 'flex flex-col gap-1'}>
                {peer.genes.map((geneName) => {
                  const found = genes.find((entry) => entry.gene === geneName);
                  const value = found ? geneValue(found) : null;
                  return (
                    <li key={geneName} className="flex flex-wrap items-baseline gap-1.5">
                      <span className="font-semibold">{geneName}:</span>
                      {!found ? (
                        <span className="font-medium text-warning">
                          <GlossaryTerm text={PROFILE_WORDS.notTested} />
                        </span>
                      ) : value ? (
                        <GlossaryTerm text={value} />
                      ) : found.status === 'conflict' ? (
                        <span className="font-medium text-warning">Report disagreement</span>
                      ) : (
                        <span className="text-muted-foreground">
                          <GlossaryTerm text={PROFILE_WORDS.notResolved} />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-2 text-sm">
            {!comparison && <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{CLASS_MATRIX_WORDS.modifiersHeading}</p>}
            <GenomicContextNotices notices={check?.contextNotices} place="row" checkRxcui={peer.rxcui} />
            <GenomicCandidateNotices notices={peer.candidateNotices} name={peer.displayName} />
            {!hasModifierNotice && <p className="text-muted-foreground">{modifiersLoaded ? CLASS_MATRIX_WORDS.modifiersCheckedEmpty : CLASS_MATRIX_WORDS.modifiersNotChecked}</p>}
          </div>
        </div>

        {check && (
          <div className="flex flex-wrap items-center gap-2 border-t border-divider pt-2">
            {(check.results.length > 0 || notices.length > 0) && (
              <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={`${id}-details`} onClick={() => setOpen((value) => !value)}>
                {open ? PROFILE_WORDS.close : PROFILE_WORDS.open}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={copyBasis}>
              {copyState === 'copied' ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy the evidence for this drug'}
            </Button>
            <span className="sr-only" role="status" aria-live="polite">
              {copyState === 'copied' ? 'Evidence for this drug copied.' : copyState === 'failed' ? 'Could not copy the evidence for this drug.' : ''}
            </span>
          </div>
        )}

        {check && open && (
          <div id={`${id}-details`} className="flex flex-col gap-4 border-t border-divider pt-3 text-sm">
            {check.results.map((result) => (
              <GenomicResultLayers evidenceOnly={comparison} key={result.resultId} result={result} genes={genes} knowledgeChanged={check.knowledgeChanged} />
            ))}
            <GenomicNoticeEvidence items={notices} />
          </div>
        )}
      </article>
    </li>
  );
}
