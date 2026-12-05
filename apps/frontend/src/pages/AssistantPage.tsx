import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp } from 'lucide-react';
import { answerFor, answerForHit, articlesFor, helpScreenOf, type HelpAnswer as Answer, type HelpHit, type HelpScreen } from '@telesphoros/help-content';
import { useAuth } from '@/auth/AuthProvider';
import { ASSISTANT_PATH, HELP_EXCHANGE_LIMIT, useAssistantConversation, type AssistantState } from '@/components/help/AssistantProvider';
import { HelpAnswer } from '@/components/help/HelpAnswer';
import { HelpModelAnswer } from '@/components/help/HelpModelAnswer';
import { HelpHitList } from '@/components/help/HelpHitList';
import { AssistantWelcome } from '@/components/help/AssistantWelcome';
import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { PromptInput } from '@/components/prompt-kit/PromptInput';
import { PromptInputTextarea } from '@/components/prompt-kit/PromptInputTextarea';
import { PromptSuggestion } from '@/components/prompt-kit/PromptSuggestion';
import { MessageContent } from '@/components/prompt-kit/MessageContent';
import { Tooltip } from '@/components/arc/Tooltip';
import { Button } from '@/components/ui/Button';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useAppLanguage } from '@/lib/appLanguage';
import { askHelpRoute, MODEL_LABEL, modelMayAnswer } from '@/lib/assistantModel';
import { helpCorpusFor, helpPromptsFor } from '@/lib/helpCorpus';
import { HELP_WORDS } from '@/lib/helpWords';
import '@/styles/one-screen.css';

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
 *
 * Slice C1c draws it as the home chat was drawn before spec 052 RC1b removed it (`styles/one-screen.css`): a centred column that fills the
 * window, the welcome before anything is asked, the person's messages as bubbles on the right, the answers as plain text under their source
 * line, and the rounded box docked at the bottom with a round send button. The box is kept compact (plan section 6): one line at rest that
 * grows with the question, and the send button drawn as a 32 px circle inside its 44 px target.
 */
export default function AssistantPage() {
  usePageTitle(HELP_WORDS.title);
  const { roles, apiFetch, preferredName } = useAuth();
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

  const started = exchanges.length > 0;

  return (
    <div className="chat-home">
      <div className="one-screen-column flex flex-1 flex-col">
        <div className="flex items-center justify-between gap-2">
          {from && screen && screen !== 'worklist' ? (
            <Link to={from} className="inline-flex min-h-control items-center text-sm text-muted-foreground underline-offset-2 hover:underline">
              {HELP_WORDS.backTo(SCREEN_NAMES[screen])}
            </Link>
          ) : (
            <BackToHomeLink />
          )}
          {started && (
            <Button type="button" variant="ghost" size="sm" onClick={clearConversation}>
              {HELP_WORDS.clear}
            </Button>
          )}
        </div>
        {resolved.showingEnglishFallback && (
          <p lang="en" className="mt-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            {HELP_WORDS.englishFallbackNote}
          </p>
        )}

        {!started ? (
          <AssistantWelcome preferredName={preferredName}>
            <div className="flex flex-col gap-6" lang={language === 'es' ? 'en' : undefined}>
              {prompts.length > 0 && (
                <section aria-labelledby="assistant-prompts-heading" className="flex flex-col gap-2">
                  <h2 id="assistant-prompts-heading" className="sr-only">
                    {HELP_WORDS.suggestedQuestions}
                  </h2>
                  <div className="flex flex-wrap justify-center gap-2">
                    {prompts.map((prompt) => (
                      <PromptSuggestion key={prompt} type="button" onClick={() => ask(prompt)}>
                        {prompt}
                      </PromptSuggestion>
                    ))}
                  </div>
                </section>
              )}
              <section aria-labelledby="assistant-list-heading" className="flex flex-col gap-1">
                <h2 id="assistant-list-heading" className="text-sm font-medium text-muted-foreground">
                  {HELP_WORDS.forThisPage}
                </h2>
                {forThisPage.length === 0 ? <p className="text-sm text-muted-foreground">{HELP_WORDS.nothingForThisPage}</p> : <HelpHitList hits={forThisPage} onOpen={openHit} />}
              </section>
            </div>
          </AssistantWelcome>
        ) : (
          <section aria-labelledby="assistant-conversation-heading" className="flex flex-1 flex-col gap-3 py-6">
            {/* Once asked, the welcome's heading is kept for screen readers only, as the home chat's was (specs/024). */}
            <h1 className="sr-only">{HELP_WORDS.title}</h1>
            {/* The page's level 2 heading for the answers' level 3 ones. Read by screen readers only. */}
            <h2 id="assistant-conversation-heading" className="sr-only">
              {HELP_WORDS.conversation}
            </h2>
            <div role="log" aria-label={HELP_WORDS.conversation} className="flex flex-col gap-4">
              <ol className="flex flex-col gap-5">
                {exchanges.map((exchange) => (
                  <Fragment key={exchange.id}>
                    {exchange.asked !== null && (
                      <li aria-label={HELP_WORDS.you} className="flex justify-end">
                        <MessageContent className="one-screen-you rounded-2xl bg-surface px-4 py-2 text-base">{exchange.asked}</MessageContent>
                      </li>
                    )}
                    <li ref={exchange.id === newestId ? newest : undefined} aria-label={HELP_WORDS.helpSays} className="flex flex-col gap-2 break-words">
                      {/* Every answer says where it came from (AI-D2, R4): the label only on a model answer the lane released. */}
                      {!exchange.pending && <p className="text-xs text-muted-foreground">{exchange.model ? MODEL_LABEL : HELP_WORDS.source}</p>}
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
          </section>
        )}
      </div>

      {/* The home chat's box, docked at the bottom of the window (specs/024). */}
      <div className="one-screen-column one-screen-dock sticky bg-background pt-2 pb-3">
        <div className="one-screen-box">
          <PromptInput label={HELP_WORDS.composer} value={draft} onValueChange={setDraft} onSubmit={send} className="border-0 bg-transparent p-0">
            <PromptInputTextarea
              id={QUESTION_ID}
              aria-label={HELP_WORDS.ask}
              placeholder={HELP_WORDS.ask}
              maxLength={HELP_QUESTION_LIMIT}
              rows={1}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="send"
              className="bg-transparent px-1 py-2.5 text-base"
            />
            <div className="flex justify-end">
              <Tooltip label={HELP_WORDS.send}>
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  className="size-11 rounded-full p-0"
                  aria-label={HELP_WORDS.send}
                  aria-disabled={draft.trim().length === 0}
                  onClick={focusQuestion}
                >
                  <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <ArrowUp className="size-4" />
                  </span>
                </Button>
              </Tooltip>
            </div>
          </PromptInput>
        </div>
      </div>
    </div>
  );
}
