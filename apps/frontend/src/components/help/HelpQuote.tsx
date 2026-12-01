import { useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { HELP_SCREENS, type HelpHit } from '@telesphoros/help-content';
import type { AppLanguage } from '@/lib/appLanguage';
import { HELP_WORDS, helpFoot } from '@/lib/helpWords';

/** How a hit is named on a button: an article by its title, a glossary word as "Word: term". */
export const hitTitle = (hit: HelpHit) => (hit.kind === 'article' ? hit.article.title : `${HELP_WORDS.word}: ${hit.entry.term}`);
/** How a quoted hit is headed: "From: title" for an article, "Word: term" for a glossary word. */
const quoteHeading = (hit: HelpHit) => (hit.kind === 'article' ? `${HELP_WORDS.from}: ${hit.article.title}` : hitTitle(hit));

/**
 * Spec 053 slice C1 + UI Slice 4: one article or glossary word, quoted whole in Help's answer: its paragraphs, its links to the app's
 * screens, its always-visible review foot (draft or signers), and an expandable citation pill showing structured source provenance. The
 * words are the reviewed content's own; nothing is reworded.
 */
export function HelpQuote({ hit, headingId, onLeave }: { hit: HelpHit; headingId: string; onLeave: () => void }) {
  const [showSource, setShowSource] = useState(false);
  const detailsId = useId();
  const item = hit.kind === 'article' ? hit.article : hit.entry;
  const statusLabel = item.status === 'signed' ? 'Reviewed' : 'Draft';
export function HelpQuote({ hit, headingId, onLeave, contentLang }: { hit: HelpHit; headingId: string; onLeave: () => void; contentLang?: AppLanguage }) {
  return (
    <article aria-labelledby={headingId} lang={contentLang} className="flex flex-col gap-3">
      <h3 id={headingId} tabIndex={-1} className="font-medium">
        {quoteHeading(hit)}
      </h3>
      {hit.kind === 'article' ? hit.article.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>) : <p>{hit.entry.body}</p>}
      {hit.kind === 'article' && hit.article.links.length > 0 && (
        <ul className="flex flex-col gap-1">
          {hit.article.links.map((link) => (
            <li key={link.screen}>
              <Link to={HELP_SCREENS[link.screen]} onClick={onLeave} className="inline-flex min-h-control items-center font-medium underline underline-offset-2">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">{helpFoot(item)}</p>
          <button
            type="button"
            aria-expanded={showSource}
            aria-controls={detailsId}
            onClick={() => setShowSource((value) => !value)}
            className="inline-flex min-h-control items-center gap-1 rounded-full border border-divider bg-muted px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {showSource ? <ChevronDown aria-hidden="true" className="size-3.5" /> : <ChevronRight aria-hidden="true" className="size-3.5" />}
            Source details ({statusLabel})
          </button>
        </div>
        {showSource && (
          <div id={detailsId} className="rounded-md border border-divider bg-muted px-3 py-2 text-xs text-muted-foreground">
            {hit.kind === 'article' ? (
              <>
                <p>Source: Product Help article · Article ID: {hit.article.id}</p>
                <p>Screens: {hit.article.screens.join(', ')}</p>
              </>
            ) : (
              <p>Source: Genomic glossary · Term ID: {hit.entry.id}</p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
