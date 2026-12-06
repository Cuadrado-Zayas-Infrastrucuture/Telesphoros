import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { hitKey, type HelpHit } from '@telesphoros/help-content';
import { Button } from '@/components/ui/Button';
import { HELP_WORDS } from '@/lib/helpWords';
import { HelpListRow } from './HelpListRow';
import { hitTitle } from './HelpQuote';

/** How many rows show before "More for this page", so the welcome fits on one screen (plan-slice-c1c.md sections 7 and 8). */
const SHOWN = 3;

/**
 * "For this page", before anything is asked (plan-slice-c1c.md section 8): one list, the page's questions first, each asked when chosen,
 * then the page's articles, each answered when chosen. The caller leaves out an article that one of the questions already opens. Three rows
 * show; "More for this page" shows the rest, goes, and moves the focus to the first row it added.
 */
export function AssistantForThisPage({
  questions,
  hits,
  onAsk,
  onOpen,
}: {
  questions: readonly string[];
  hits: readonly HelpHit[];
  onAsk: (question: string) => void;
  onOpen: (hit: HelpHit) => void;
}) {
  const [all, setAll] = useState(false);
  const firstAdded = useRef<HTMLLIElement>(null);
  const rows = [
    ...questions.map((question) => ({ key: `question:${question}`, words: question, choose: () => onAsk(question) })),
    ...hits.map((hit) => ({ key: hitKey(hit), words: hitTitle(hit), choose: () => onOpen(hit) })),
  ];
  const shown = all ? rows : rows.slice(0, SHOWN);

  useEffect(() => {
    if (all) firstAdded.current?.querySelector('button')?.focus();
  }, [all]);

  return (
    <section aria-labelledby="assistant-list-heading" className="flex flex-col gap-1">
      <h2 id="assistant-list-heading" className="text-sm font-medium text-muted-foreground">
        {HELP_WORDS.forThisPage}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{HELP_WORDS.nothingForThisPage}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {shown.map((row, index) => (
            <li key={row.key} ref={index === SHOWN ? firstAdded : undefined}>
              <HelpListRow onSelect={row.choose}>{row.words}</HelpListRow>
            </li>
          ))}
        </ul>
      )}
      {shown.length < rows.length && (
        <Button variant="ghost" className="min-h-control w-full justify-start gap-1 font-medium text-muted-foreground" onClick={() => setAll(true)}>
          {HELP_WORDS.moreForThisPage}
          <ChevronDown aria-hidden="true" className="size-4" />
        </Button>
      )}
    </section>
  );
}
