import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { answerFor, answerForHit, articlesFor, helpScreenOf, type HelpAnswer as Answer, type HelpHit, type HelpScreen } from '@telesphoros/help-content';
import { useAuth } from '@/auth/AuthProvider';
import { ASSISTANT_PATH, HELP_EXCHANGE_LIMIT, useAssistantConversation, type AssistantState } from '@/components/help/AssistantProvider';
import { HelpAnswer } from '@/components/help/HelpAnswer';
import { HelpModelAnswer } from '@/components/help/HelpModelAnswer';
import { HelpHitList } from '@/components/help/HelpHitList';
import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { PromptInput } from '@/components/prompt-kit/PromptInput';
import { PromptInputTextarea } from '@/components/prompt-kit/PromptInputTextarea';
import { PromptSuggestion } from '@/components/prompt-kit/PromptSuggestion';
import { MessageContent } from '@/components/prompt-kit/MessageContent';
import { Button } from '@/components/ui/Button';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useAppLanguage } from '@/lib/appLanguage';
import { askHelpRoute, MODEL_LABEL, modelMayAnswer } from '@/lib/assistantModel';
import { helpCorpusFor, helpPromptsFor } from '@/lib/helpCorpus';
import { HELP_WORDS } from '@/lib/helpWords';

/** The most a question may hold: what the help lane's route accepts (`HELP_LIMITS.maxQuestionChars`, spec 053 C3b). */
export const HELP_QUESTION_LIMIT = 500;

/** The page a "Back to" link names, for each screen AI assistance can be opened from. */
const SCREEN_NAMES: Readonly<Record<HelpScreen, string>> = {
  worklist: 'home',
  patients: 'Patients',
  'new-patient': 'Add a patient',
  patient: 'the patient',
  reports: 'Reports',
  upload: 'Attach a report',
  'follow-ups': 'Follow-ups',
  settings: 'Settings',
  usage: 'Usage',
};

const QUESTION_ID = 'assistant-question';
const focusQuestion = () => document.getElementById(QUESTION_ID)?.focus();

/**
 * Spec 053 slice C1b (AI-D1 to AI-D3): Help, renamed "AI assistance" and made a page with the old home chat's look. It answers exactly as
 * Help did: from the reviewed articles and the glossary, refusing a question about a patient before any search (`answerFor`), and it says
 * where every answer came from. It answers for the screen the person came from, which reaches it in the router's state, never the address.
 * The conversation is held by `AssistantProvider`, in memory only. It reads no patient data and takes no action.
 */
export default function AssistantPage() {
  usePageTitle(HELP_WORDS.title);
  const { roles, apiFetch } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const opened = (location.state ?? null) as AssistantState | null;
  const from = opened?.from;
  const screen = from ? helpScreenOf(from) : null;
  const { language } = useAppLanguage();
  const resolved = useMemo(() => helpCorpusFor(language), [language]);
  const { exchanges, add, settle, clear } = useAssistantConversation();
  const [draft, setDraft] = useState('');
  // The answer to focus once it is drawn: a chosen or requested article, so it is read next. A ref, because it only moves the focus.
  const focusNext = useRef<number | null>(null);
  const newest = useRef<HTMLLIElement>(null);
  const handled = useRef<string | null>(null);
  const forThisPage = articlesFor(resolved.corpus.articles, screen, roles).map((article): HelpHit => ({ kind: 'article', article }));
  const prompts = helpPromptsFor(screen, roles);
  const newestId = exchanges.at(-1)?.id;
  // Answers are for the screen the person came from: its articles, and on a patient's page the way back to their results.
  const answeringFor = from ?? ASSISTANT_PATH;

  // The newest answer is brought into view; after a chosen article, the focus moves to its heading so it is read next.
  useEffect(() => {
    newest.current?.scrollIntoView?.({ block: 'start' });
    if (focusNext.current !== null && focusNext.current === newestId) document.getElementById(`help-answer-${newestId}-heading`)?.focus();
  }, [newestId]);

  // An article asked for (the command bar, a "Learn why" link, the glossary) is answered once per visit; the state is then replaced, so going
  // back or reloading does not add it again.
  const articleId = opened?.articleId;
  useEffect(() => {
    if (!articleId || handled.current === location.key) return;
    handled.current = location.key;
    void navigate(ASSISTANT_PATH, { replace: true, state: { from } satisfies AssistantState });
    const article = resolved.corpus.articles.find((item) => item.id === articleId);
    if (article) focusNext.current = add(null, answerForHit({ kind: 'article', article }));
  }, [articleId, location.key, from, navigate, add, resolved.corpus.articles]);

  const ask = (question: string) => {
    focusNext.current = null;
    setDraft('');
    const curated = answerFor(question, resolved.corpus, answeringFor, roles);
    if (!modelMayAnswer(curated, language)) {
      add(question, curated);
      return;
    }
    // Spec 053 C4c (C4-D3): the server's help lane may answer. One answer shows when it settles: the released model answer, or this curated one.
    const id = add(question, curated, true);
    void askHelpRoute(apiFetch, question, answeringFor).then((model) => settle(id, model));
  };
  const send = () => {
    const question = draft.trim();
    focusQuestion();
    if (question.length > 0) ask(question);
  };
  const openHit = (hit: HelpHit) => {
    focusNext.current = add(null, answerForHit(hit));
  };
  const clearConversation = () => {
    focusNext.current = null;
    clear();
    setDraft('');
    focusQuestion();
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
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {from && screen && screen !== 'worklist' ? (
        <Link to={from} className="inline-flex min-h-control items-center self-start text-sm text-muted-foreground underline-offset-2 hover:underline">
          {HELP_WORDS.backTo(SCREEN_NAMES[screen])}
        </Link>
      ) : (
        <div className="self-start">
          <BackToHomeLink />
        </div>
      )}
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{HELP_WORDS.title}</h1>
        <p className="text-muted-foreground">{HELP_WORDS.intro}</p>
      </header>
      {resolved.showingEnglishFallback && (
        <p lang="en" className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
          {HELP_WORDS.englishFallbackNote}
        </p>
      )}

      {exchanges.length === 0 ? (
        <div className="flex flex-col gap-6" lang={language === 'es' ? 'en' : undefined}>
          {prompts.length > 0 && (
            <section aria-labelledby="assistant-prompts-heading" className="flex flex-col gap-2">
              <h2 id="assistant-prompts-heading" className="text-sm font-medium text-muted-foreground">
                {HELP_WORDS.suggestedQuestions}
              </h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {prompts.map((prompt) => (
                  <PromptSuggestion key={prompt} type="button" onClick={() => ask(prompt)}>
                    {prompt}
                  </PromptSuggestion>
                ))}
              </div>
            </section>
          )}
          <section aria-labelledby="assistant-list-heading" className="flex flex-col gap-2">
            <h2 id="assistant-list-heading" className="font-medium">
              {HELP_WORDS.forThisPage}
            </h2>
            {forThisPage.length === 0 ? <p className="text-sm text-muted-foreground">{HELP_WORDS.nothingForThisPage}</p> : <HelpHitList hits={forThisPage} onOpen={openHit} />}
          </section>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* The page's level 2 heading for the answers' level 3 ones (the drawer's title was it before). Read by screen readers only. */}
          <h2 className="sr-only">{HELP_WORDS.conversation}</h2>
          <div className="flex justify-end">
            <Button type="button" variant="ghost" size="sm" onClick={clearConversation}>
              {HELP_WORDS.clear}
            </Button>
          </div>
          <div role="log" aria-label={HELP_WORDS.conversation} className="flex flex-col gap-4">
            <ol className="flex flex-col gap-6">
              {exchanges.map((exchange) => (
                <Fragment key={exchange.id}>
                  {exchange.asked !== null && (
                    <li aria-label={HELP_WORDS.you} className="ml-12 flex justify-end">
                      <MessageContent className="flex flex-col gap-1 bg-primary/10">
                        <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
                          {HELP_WORDS.you}
                        </span>
                        <span>{exchange.asked}</span>
                      </MessageContent>
                    </li>
                  )}
                  <li
                    ref={exchange.id === newestId ? newest : undefined}
                    aria-label={HELP_WORDS.helpSays}
                    className="mr-6 flex flex-col gap-2 rounded-lg border border-border bg-panel p-4 break-words"
                  >
                    <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                      <span aria-hidden="true" className="font-medium">
                        {HELP_WORDS.helpSays}
                      </span>
                      {/* Every answer says where it came from (AI-D2, R4): the label only on a model answer the lane released. */}
                      {!exchange.pending && <span>{exchange.model ? MODEL_LABEL : HELP_WORDS.source}</span>}
                    </p>
                    {exchange.pending ? (
                      <p role="status">{HELP_WORDS.writing}</p>
                    ) : exchange.model ? (
                      <HelpModelAnswer answer={exchange.model} articles={resolved.corpus.articles} glossary={resolved.corpus.glossary} id={`help-answer-${exchange.id}`} />
                    ) : (
                      <HelpAnswer
                        answer={exchange.answer}
                        id={`help-answer-${exchange.id}`}
                        onOpen={openHit}
                        refusalText={resolved.refusal}
                        contentLang={contentLangFor(exchange.answer)}
                      />
                    )}
                  </li>
                </Fragment>
              ))}
            </ol>
            {exchanges.length >= HELP_EXCHANGE_LIMIT && <p className="text-sm text-muted-foreground">{HELP_WORDS.limit}</p>}
          </div>
        </div>
      )}

      <div className="sticky bottom-0 bg-background pt-2 pb-4">
        <PromptInput label={HELP_WORDS.composer} value={draft} onValueChange={setDraft} onSubmit={send} className="flex flex-col gap-2 shadow-panel">
          <PromptInputTextarea
            id={QUESTION_ID}
            aria-label={HELP_WORDS.ask}
            placeholder={HELP_WORDS.ask}
            maxLength={HELP_QUESTION_LIMIT}
            rows={2}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="send"
          />
          <div className="flex justify-end">
            <Button type="submit" onClick={focusQuestion}>
              {HELP_WORDS.send}
            </Button>
          </div>
        </PromptInput>
      </div>
    </div>
  );
}
