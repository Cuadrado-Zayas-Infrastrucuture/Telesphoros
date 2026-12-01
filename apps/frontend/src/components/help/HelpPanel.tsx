import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Role } from '@telesphoros/shared-types';
import { Button } from '@/components/ui/Button';
import { ContextDrawer } from '@/components/ui/ContextDrawer';
import { useAppLanguage } from '@/lib/appLanguage';
import { answerFor, answerForHit, type HelpAnswer as Answer } from '@/lib/helpConversation';
import { helpCorpusFor, helpPromptsFor } from '@/lib/helpCorpus';
import { articlesFor, helpScreenOf, type HelpHit } from '@/lib/helpSearch';
import { HELP_WORDS } from '@/lib/helpWords';
import { HelpAnswer } from './HelpAnswer';
import { HelpHitList } from './HelpHitList';

/** The exchanges kept on screen while the drawer is open; the oldest goes first (plan C1-D2). */
export const HELP_EXCHANGE_LIMIT = 20;

interface Exchange {
  id: number;
  /** What the person typed; null when they chose an article from a list, because they typed nothing (plan C1-D1). */
  asked: string | null;
  answer: Answer;
}

/**
 * Spec 051 slice H2, made a conversation by spec 053 slice C1, and enhanced by UI Slice 3: the help panel, in the app's side drawer
 * (H-D4). Before anything is asked it shows screen/role-aware starter questions and this screen's articles. The person asks and presses
 * Enter; Help answers from the reviewed articles and the glossary, refusing a question about a patient before any search (`answerFor`).
 * The conversation lives in memory only for the current sign-in session: it persists across drawer toggles, resets on explicit Clear or
 * sign-out, and nothing typed is sent, stored, or put in the address. It reads no patient data.
 */
export function HelpPanel({
  open,
  onClose,
  pathname,
  roles,
  initialArticleId,
  onInitialArticleHandled,
}: {
  open: boolean;
  onClose: () => void;
  pathname: string;
  roles: readonly Role[];
  initialArticleId?: string | null;
  onInitialArticleHandled?: () => void;
}) {
  const { language } = useAppLanguage();
  const resolved = useMemo(() => helpCorpusFor(language), [language]);
  const [draft, setDraft] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [focusOn, setFocusOn] = useState<number | null>(null);
  const nextId = useRef(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const newest = useRef<HTMLLIElement>(null);
  const screen = helpScreenOf(pathname);
  const forThisPage = articlesFor(resolved.corpus.articles, screen, roles).map((article): HelpHit => ({ kind: 'article', article }));
  const prompts = helpPromptsFor(screen, roles);
  const newestId = exchanges.at(-1)?.id;

  // The newest answer is brought into view; after a chosen article, the focus moves to its heading so it is read next.
  useEffect(() => {
    newest.current?.scrollIntoView?.({ block: 'start' });
    if (focusOn !== null) document.getElementById(`help-answer-${focusOn}-heading`)?.focus();
  }, [newestId, focusOn]);

  useEffect(() => {
    if (!open || !initialArticleId) return;
    const article = resolved.corpus.articles.find((item) => item.id === initialArticleId);
    onInitialArticleHandled?.();
    if (!article) return;
    const id = nextId.current++;
    setExchanges((before) => [...before, { id, asked: null, answer: answerForHit({ kind: 'article', article }) }].slice(-HELP_EXCHANGE_LIMIT));
    setFocusOn(id);
  }, [open, initialArticleId, onInitialArticleHandled, resolved.corpus.articles]);

  const add = (asked: string | null, answer: Answer) => {
    const id = nextId.current++;
    setExchanges((before) => [...before, { id, asked, answer }].slice(-HELP_EXCHANGE_LIMIT));
    return id;
  };
  const submitQuestion = (asked: string) => {
    add(asked, answerFor(asked, resolved.corpus, pathname, roles));
    setDraft('');
    setFocusOn(null);
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    const asked = draft.trim();
    box.current?.focus();
    if (asked.length === 0) return;
    submitQuestion(asked);
  };
  const openHit = (hit: HelpHit) => setFocusOn(add(null, answerForHit(hit)));
  const clearConversation = () => {
    setExchanges([]);
    setDraft('');
    setFocusOn(null);
    box.current?.focus();
  };
  const close = () => {
    setDraft('');
    setFocusOn(null);
    onClose();
  };

  const contentLangFor = (answer: Answer) => {
    if (language !== 'es') return undefined;
    if (answer.kind === 'refusal') return resolved.refusalLanguage === 'en' ? 'en' : undefined;
    if (answer.kind === 'quote') {
      const hitLang = answer.hit.kind === 'article' ? resolved.articleLanguage(answer.hit.article.id) : resolved.glossaryLanguage(answer.hit.entry.id);
      return hitLang === 'en' ? 'en' : undefined;
    }
    return 'en';
  };

  return (
    <ContextDrawer open={open} onClose={close} title={HELP_WORDS.title} id="help-panel" closeLabel={HELP_WORDS.close} headingRef={heading} dismissOnBackdrop>
      <div className="flex min-h-full flex-col gap-4">
        {resolved.showingEnglishFallback && (
          <p lang="en" className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            {HELP_WORDS.englishFallbackNote}
          </p>
        )}
        {exchanges.length === 0 ? (
          <div className="flex flex-col gap-4" lang={language === 'es' ? 'en' : undefined}>
            <p>{HELP_WORDS.intro}</p>
            {prompts.length > 0 && (
              <section aria-labelledby="help-prompts-heading" className="flex flex-col gap-2">
                <h3 id="help-prompts-heading" className="text-sm font-medium text-muted-foreground">
                  {HELP_WORDS.suggestedQuestions}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {prompts.map((prompt) => (
                    <Button key={prompt} type="button" variant="outline" size="sm" onClick={() => submitQuestion(prompt)}>
                      {prompt}
                    </Button>
                  ))}
                </div>
              </section>
            )}
            <section aria-labelledby="help-list-heading" className="flex flex-col gap-2">
              <h3 id="help-list-heading" className="font-medium">
                {HELP_WORDS.forThisPage}
              </h3>
              {forThisPage.length === 0 ? <p className="text-sm text-muted-foreground">{HELP_WORDS.nothingForThisPage}</p> : <HelpHitList hits={forThisPage} onOpen={openHit} />}
            </section>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex justify-end">
              <Button type="button" variant="ghost" size="sm" onClick={clearConversation}>
                {HELP_WORDS.clear}
              </Button>
            </div>
            <div role="log" aria-label={HELP_WORDS.conversation} className="flex flex-col gap-4">
              <ol className="flex flex-col gap-4">
                {exchanges.map((exchange) => (
                  <Fragment key={exchange.id}>
                    {exchange.asked !== null && (
                      <li aria-label={HELP_WORDS.you} className="ml-8 flex flex-col gap-1 self-end rounded-lg bg-muted px-3 py-2 break-words">
                        <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
                          {HELP_WORDS.you}
                        </span>
                        <span>{exchange.asked}</span>
                      </li>
                    )}
                    <li
                      ref={exchange.id === newestId ? newest : undefined}
                      aria-label={HELP_WORDS.helpSays}
                      className="flex flex-col gap-1 rounded-lg border border-border bg-panel px-3 py-2 break-words"
                    >
                      <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
                        {HELP_WORDS.helpSays}
                      </span>
                      <HelpAnswer
                        answer={exchange.answer}
                        id={`help-answer-${exchange.id}`}
                        onOpen={openHit}
                        onLeave={close}
                        refusalText={resolved.refusal}
                        contentLang={contentLangFor(exchange.answer)}
                      />
                    </li>
                  </Fragment>
                ))}
              </ol>
              {exchanges.length >= HELP_EXCHANGE_LIMIT && <p className="text-sm text-muted-foreground">{HELP_WORDS.limit}</p>}
            </div>
          </div>
        )}
        <form onSubmit={send} className="sticky -bottom-5 mt-auto -mx-5 -mb-5 flex items-end gap-2 border-t border-divider bg-panel px-5 py-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
            {HELP_WORDS.ask}
            <input
              ref={box}
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="send"
              className="min-h-control rounded-md border border-input bg-background px-3 text-base font-normal"
            />
          </label>
          <Button type="submit" className="min-h-control">
            {HELP_WORDS.send}
          </Button>
        </form>
      </div>
    </ContextDrawer>
  );
}
