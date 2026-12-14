import { useEffect, useId, useRef, useState } from 'react';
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
import { checkSentence, conflictLine, noticeEvidenceOf, PROFILE_WORDS } from '@/lib/genomicProfileWords';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';
import { formatCheckBasis } from '@/lib/pgxBasisText';
import { checkOutcome, isNoGuidanceOutcome, NO_GUIDANCE_MARKER, showsWording } from '@/lib/resultStatus';

const COPY_FEEDBACK_MS = 1800;

/**
 * One medication, or one drug checked before prescribing, in three layers (spec 044 slice B, section 4). Layer 1 is always shown: the drug,
 * its outcome badge, the sentence that word carries and, where a verified cell gives one, CPIC's recommendation quoted exactly with its strength and
 * the gene it rests on, then any notice that a medication this patient takes can change that gene's effect (spec 045 N3). Layers 2 (why)
 * and 3 (the evidence, with each notice's source) open together.
 *
 * C2: every word renders the same layout at the same size, with the same left-border treatment — a recommendation gets the primary teal
 * border, a held result the warning border, and a row with no guidance the same border in a neutral tone, plus the explicit "No guidance —
 * do not infer" marker. No word is quieter than the others.
 */
export function GenomicCheckRow({ check, name, genes, combination }: { check: GenomicCheck; name: string; genes: readonly GenomicGene[]; combination: boolean }) {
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
  // Layer 1 offers the decision on the first shown result, beside "Copy the evidence for this drug", so recording one does not wait for
  // the evidence to open; the layers below still offer it per result.
  const firstShown = check.results.find((result) => result.outcome === 'shown');
  const accent = check.word === 'review' ? 'border-l-4 border-l-primary' : check.word === 'held' ? 'border-l-4 border-l-warning' : 'border-l-4 border-l-border';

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
    <article aria-labelledby={`${id}-name`} className={`flex flex-col gap-2 rounded-lg border border-border bg-panel p-4 ${accent}`}>
      <h4 id={`${id}-name`} className="text-base font-semibold wrap-anywhere">
        {name}
      </h4>
      {signed && <SignedKnowledgeLabel evaluation={{ scope: SIGNED_ASSESSMENT_SCOPE }} />}
      <div className="flex flex-wrap items-center gap-3">
        <OutcomeBadge outcome={outcome} />
        {check.word === 'held' && (
          <button
            type="button"
            onClick={() => requestOpenHelp('held-results')}
            aria-label="Learn why this result is held"
            className="text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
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
      {combination && <p className="text-sm">{PROFILE_WORDS.combination}</p>}
      {check.knowledgeChanged && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-warning">{PROFILE_WORDS.knowledgeChanged}</p>
          {check.results[0] && <KnowledgeDiffPanel evaluationId={check.results[0].evaluationId} />}
        </div>
      )}
      {conflict && <p className="text-sm font-medium text-warning">{conflict}</p>}
      {check.results.filter(showsWording).map((result) => (
        <GenomicCheckLayerOne key={result.resultId} result={result} genes={genes} />
      ))}
      <GenomicContextNotices notices={check.contextNotices} place="row" checkRxcui={check.rxcui} />
      <GenomicCandidateNotices notices={check.candidateNotices} name={name} />
      {check.results.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" aria-expanded={open} aria-controls={`${id}-layers`} onClick={() => setOpen((value) => !value)}>
            {open ? PROFILE_WORDS.close : PROFILE_WORDS.open}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void copyBasis()}>
            {copyState === 'copied' ? (
              <>
                <Check aria-hidden="true" className="size-4 text-primary" />
                Copied
              </>
            ) : (
              <>
                <Copy aria-hidden="true" className="size-4" />
                Copy the evidence for this drug
              </>
            )}
          </Button>
          {firstShown && <GenomicDecisionControl resultId={firstShown.resultId} />}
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
            <GenomicResultLayers key={result.resultId} result={result} genes={genes} knowledgeChanged={check.knowledgeChanged} />
          ))}
          <GenomicNoticeEvidence items={noticeEvidenceOf(check, name)} />
        </div>
      )}
    </article>
  );
}
