import type { ContextNotice } from '@telesphoros/shared-types';
import { GlossaryTerm } from '@/components/patients/GlossaryTerm';
import { GLOSSARY_WORDS, NOTICE_WORDS, noticeSentence, noticeSourceLine } from '@/lib/genomicProfileWords';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';

/**
 * Spec 045 slice N3: the notices that a medication this patient takes can change a gene's effect, in everyday words, on a medication's row
 * or a gene's card. Always shown, never behind a button, in the amber of notices (D9). A gene's card has no opened layer, so it gives each
 * notice's source on the line under it; a row gives it under "Why, and the evidence".
 */
export function GenomicContextNotices({ notices, place, checkRxcui }: { notices: readonly ContextNotice[] | undefined; place: 'row' | 'card'; checkRxcui?: string }) {
  if (!notices || notices.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-warning-surface px-3 py-2 text-sm">
      <p className="font-semibold">{NOTICE_WORDS.lead}</p>
      <div className="flex flex-wrap items-center gap-3">
        <p>
          <GlossaryTerm text="Phenoconversion" label={GLOSSARY_WORDS.phenoconversion} />
        </p>
        <button
          type="button"
          onClick={() => requestOpenHelp('phenoconversion-notice')}
          aria-label="Learn why another medication can change a gene's effect"
          className="text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          {HELP_WORDS.readMoreInHelp}
        </button>
      </div>
      {notices.map((notice) => (
        <div key={`${notice.gene}-${notice.medication.rxcui}`} className="flex flex-col gap-1">
          <p>{noticeSentence(notice, place, checkRxcui)}</p>
          {place === 'card' && <p>{noticeSourceLine(notice)}</p>}
        </div>
      ))}
    </div>
  );
}
