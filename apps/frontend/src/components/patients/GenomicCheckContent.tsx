import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { GenomicCheck, GenomicGene } from '@telesphoros/shared-types';
import { OutcomeBadge } from '@/components/OutcomeBadge';
import { GenomicCandidateNotices } from '@/components/patients/GenomicCandidateNotices';
import { GenomicCheckLayerOne } from '@/components/patients/GenomicCheckLayerOne';
import { GenomicDecisionControl } from '@/components/patients/GenomicDecisionControl';
import { GenomicContextNotices } from '@/components/patients/GenomicContextNotices';
import { GenomicNoticeEvidence } from '@/components/patients/GenomicNoticeEvidence';
import { GenomicResultLayers } from '@/components/patients/GenomicResultLayers';
import { KnowledgeDiffPanel } from '@/components/patients/KnowledgeDiffPanel';
import { SIGNED_ASSESSMENT_SCOPE, SignedKnowledgeLabel, usesSignedKnowledge } from '@/components/SignedKnowledgeLabel';
import { Button } from '@/components/ui/Button';
import { checkSentence, conflictLine, LIST_WORDS, noticeEvidenceOf, PROFILE_WORDS } from '@/lib/genomicProfileWords';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';
import { formatCheckBasis } from '@/lib/pgxBasisText';
import { checkOutcome, isNoGuidanceOutcome, NO_GUIDANCE_MARKER, showsWording } from '@/lib/resultStatus';

const COPY_FEEDBACK_MS = 1800;

/**
 * What is said of one medication, or of one drug checked before prescribing, in three layers (spec 044 slice B, section 4), without the card or the
 * name: the medicine list's open medicine and a drug check show the same thing. Layer 1 is always shown: the outcome, the sentence its word
 * carries and, where a verified cell gives one, CPIC's recommendation quoted exactly with its strength and the gene it rests on, then any notice
 * that a medication this patient takes can change that gene's effect (spec 045 N3). Layers 2 (why) and 3 (the evidence, with each notice's
 * source) open together. A row with no guidance carries the explicit "No guidance — do not infer" marker (C2).
 */
export function GenomicCheckContent({
  check,
  name,
  genes,
  combination,
  review = false,
  beforeActions,
  comparison,
}: {
  review?: boolean;
  beforeActions?: ReactNode;
  comparison?: 'read-only' | 'review';
  check: GenomicCheck;
  name: string;
  genes: readonly GenomicGene[];
  combination: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentence = checkSentence(check);
  const conflict = conflictLine(check, genes);
  // K2c's label (B2-D5), once per row: some result here was made with the signed, real knowledge.
  const signed = check.results.some((result) => usesSignedKnowledge({ scope: result.scope ?? null }));
  const outcome = checkOutcome(check);
  const noGuidance = isNoGuidanceOutcome(outcome);
  // Layer 1 offers the decision, so recording one does not wait for the evidence to open; the layers below still offer it per result. With more than
  // one recommendation each is offered under its own words, and none is chosen for the person (specs/066 5.3).
  const shown = check.results.filter((result) => result.outcome === 'shown');

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const copyBasis = async () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(formatCheckBasis(check, name, genes));
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    resetTimer.current = setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  return (
    <>
      {signed && <SignedKnowledgeLabel evaluation={{ scope: SIGNED_ASSESSMENT_SCOPE }} />}
      <div className="flex flex-wrap items-center gap-3">
        <OutcomeBadge outcome={outcome} inline={review} />
        {check.word === 'held' && (
          <button
            type="button"
            onClick={() => requestOpenHelp('held-results')}
            aria-label="Learn why this result is held"
            className="min-h-control text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            {HELP_WORDS.learnWhy}
          </button>
        )}
      </div>
      {noGuidance && <p className="text-sm font-medium text-foreground">{NO_GUIDANCE_MARKER}</p>}
      {sentence && (
        <p className="text-sm text-muted-foreground">
          {sentence.message}
          {sentence.nextStep && ` ${sentence.nextStep}`}
        </p>
      )}
      {check.word === 'held' && <p className="text-sm font-medium">{PROFILE_WORDS.heldClinicianLine}</p>}
      {outcome !== 'held' && check.results.some((result) => result.outcome === 'held') && <p className="text-sm font-medium text-warning">{LIST_WORDS.alsoHeld}.</p>}
      {combination && <p className="text-sm">{PROFILE_WORDS.combination}</p>}
      {check.knowledgeChanged && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-warning">{PROFILE_WORDS.knowledgeChanged}</p>
          {check.results[0] && <KnowledgeDiffPanel evaluationId={check.results[0].evaluationId} />}
        </div>
      )}
      {conflict && <p className="text-sm font-medium text-warning">{conflict}</p>}
      {shown.length > 1 && <p className="text-sm font-medium">{LIST_WORDS.chooseResult}</p>}
      {check.results.filter(showsWording).map((result) => (
        <div key={result.resultId} className="flex flex-col gap-2">
          <GenomicCheckLayerOne result={result} genes={genes} review={review && !comparison} compact={!!comparison} />
          {comparison !== 'read-only' && shown.length > 1 && result.outcome === 'shown' && (
            <GenomicDecisionControl resultId={result.resultId} which={LIST_WORDS.resultOf(shown.indexOf(result) + 1, shown.length)} />
          )}
        </div>
      ))}
      <GenomicContextNotices notices={check.contextNotices} place="row" checkRxcui={check.rxcui} />
      <GenomicCandidateNotices notices={check.candidateNotices} name={name} />
      {(check.results.length > 0 || beforeActions) && (
        <div className="flex flex-wrap items-center gap-2">
          {beforeActions}
          {!comparison && shown.length === 1 && <GenomicDecisionControl resultId={shown[0]!.resultId} primary />}
          {check.results.length > 0 && (
            <>
              <Button variant="outline" size="sm" aria-expanded={open} aria-controls={`${id}-layers`} onClick={() => setOpen((value) => !value)}>
                {open ? PROFILE_WORDS.close : PROFILE_WORDS.open}
              </Button>
              <Button type="button" variant="ghost" size="sm" title={comparison ? 'Copy evidence' : undefined} onClick={() => void copyBasis()}>
                {copyState === 'copied' ? (
                  <>
                    <Check aria-hidden="true" className="size-4 text-primary" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy aria-hidden="true" className="size-4" />
                    <span className={comparison ? 'sr-only' : undefined}>Copy the evidence for this drug</span>
                  </>
                )}
              </Button>
            </>
          )}
          {copyState !== 'idle' && (
            <span role="status" className="sr-only">
              {copyState === 'copied' ? 'Evidence for this drug copied.' : 'Could not copy to clipboard.'}
            </span>
          )}
        </div>
      )}
      {open && (
        <div id={`${id}-layers`} className="flex flex-col gap-4 border-t border-border pt-3">
          {check.results.map((result) => (
            <GenomicResultLayers evidenceOnly={!!comparison} key={result.resultId} result={result} genes={genes} knowledgeChanged={check.knowledgeChanged} />
          ))}
          <GenomicNoticeEvidence items={noticeEvidenceOf(check, name)} />
        </div>
      )}
    </>
  );
}
