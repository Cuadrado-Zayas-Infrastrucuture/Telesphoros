import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { GenomicCheck, GenomicGene } from '@telesphoros/shared-types';
import { GenomicCandidateNotices } from '@/components/patients/GenomicCandidateNotices';
import { GenomicCheckLayerOne } from '@/components/patients/GenomicCheckLayerOne';
import { GenomicContextNotices } from '@/components/patients/GenomicContextNotices';
import { GenomicNoticeEvidence } from '@/components/patients/GenomicNoticeEvidence';
import { GenomicResultLayers } from '@/components/patients/GenomicResultLayers';
import { GlossaryTerm } from '@/components/patients/GlossaryTerm';
import { KnowledgeDiffPanel } from '@/components/patients/KnowledgeDiffPanel';
import { SIGNED_ASSESSMENT_SCOPE, SignedKnowledgeLabel, usesSignedKnowledge } from '@/components/SignedKnowledgeLabel';
import { Button } from '@/components/ui/Button';
import { checkSentence, conflictLine, noticeEvidenceOf, PROFILE_WORDS, WORD_LABELS } from '@/lib/genomicProfileWords';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';
import { formatCheckBasis } from '@/lib/pgxBasisText';
import { showsWording } from '@/lib/resultStatus';

const WORD_TONE: Readonly<Record<GenomicCheck['word'], string>> = {
  // The action teal for guidance to act on; the amber of notices for Held; never the signal tangerine, and never colour alone.
  review: 'text-primary',
  held: 'text-warning',
  'no-recommendation': '',
  'no-guideline-loaded': '',
};

const COPY_FEEDBACK_MS = 1800;

/**
 * One medication, or one drug checked before prescribing, in three layers (spec 044 slice B, section 4). Layer 1 is always shown: the drug,
 * its word, the sentence that word carries and, where a verified cell gives one, CPIC's recommendation quoted exactly with its strength and
 * the gene it rests on, then any notice that a medication this patient takes can change that gene's effect (spec 045 N3). Layers 2 (why)
 * and 3 (the evidence, with each notice's source) open together.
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
  const compact = check.word === 'no-recommendation' || check.word === 'no-guideline-loaded';
  const accent = check.word === 'review' ? 'border-l-4 border-l-primary' : check.word === 'held' ? 'border-l-4 border-l-warning' : '';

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
    <article
      aria-labelledby={`${id}-name`}
      data-density={compact ? 'compact' : 'standard'}
      className={compact ? 'flex flex-col gap-1 rounded-lg border border-divider bg-panel px-3 py-2' : `flex flex-col gap-2 rounded-lg border border-border bg-panel p-4 ${accent}`}
    >
      {compact ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h4 id={`${id}-name`} className="text-sm font-semibold wrap-anywhere">
            {name}
          </h4>
          <p className="text-sm font-medium text-muted-foreground">
            <GlossaryTerm text={WORD_LABELS[check.word]} />
          </p>
        </div>
      ) : (
        <>
          <h4 id={`${id}-name`} className="text-base font-semibold wrap-anywhere">
            {name}
          </h4>
          {signed && <SignedKnowledgeLabel evaluation={{ scope: SIGNED_ASSESSMENT_SCOPE }} />}
          <div className="flex flex-wrap items-center gap-3">
            <p className={`font-semibold ${WORD_TONE[check.word]}`}>
              <GlossaryTerm text={WORD_LABELS[check.word]} />
            </p>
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
        </>
      )}
      {compact && signed && <SignedKnowledgeLabel evaluation={{ scope: SIGNED_ASSESSMENT_SCOPE }} />}
      {sentence && (
        <p className={compact ? 'text-xs text-muted-foreground' : 'text-sm text-muted-foreground'}>
          {sentence.message}
          {sentence.nextStep && ` ${sentence.nextStep}`}
        </p>
      )}
      {combination && <p className={compact ? 'text-xs' : 'text-sm'}>{PROFILE_WORDS.combination}</p>}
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
                Copy verified PGx basis
              </>
            )}
          </Button>
          {copyState !== 'idle' && (
            <span role="status" className="sr-only">
              {copyState === 'copied' ? 'Verified PGx basis copied.' : 'Could not copy to clipboard.'}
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
