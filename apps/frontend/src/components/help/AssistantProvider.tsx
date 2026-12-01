import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { HelpAnswer } from '@telesphoros/help-content';
import { useAuth } from '@/auth/AuthProvider';
import type { ModelAnswer } from '@/lib/assistantModel';
import { onOpenHelp } from '@/lib/helpEvents';

/** The page AI assistance lives on (spec 053 slice C1b, AI-D1). Not `/chat`, which still goes to the home (spec 052 RC-D2). */
export const ASSISTANT_PATH = '/assistant';

/** The exchanges kept on screen; the oldest goes first (plan C1-D2). */
export const HELP_EXCHANGE_LIMIT = 20;

export interface Exchange {
  id: number;
  /** What the person typed; null when they chose an article or it was opened for them, because they typed nothing (plan C1-D1). */
  asked: string | null;
  /** The curated answer, always: it shows unless a model answer was released for this exchange. */
  answer: HelpAnswer;
  /** Spec 053 C4c: true while the server's help lane is writing; the page shows one line instead of an answer until it settles. */
  pending?: boolean;
  /** The released model answer, when the lane gave one. */
  model?: ModelAnswer | null;
}

/**
 * What the page is opened with, in the router's state and never in the address: the page the person came from, so the answers and the
 * suggestions are for that screen, and an article to answer with (the command bar, a "Learn why" link, the glossary's handoff).
 */
export interface AssistantState {
  from?: string;
  articleId?: string;
}

/** Where a link to AI assistance says the person came from: the page they are on, or, on AI assistance itself, the page it was opened from. */
export function assistantFrom(pathname: string, state: unknown): string | undefined {
  return pathname === ASSISTANT_PATH ? (state as AssistantState | null)?.from : pathname;
}

interface Conversation {
  exchanges: readonly Exchange[];
  /** Adds one exchange and returns its id; `pending` when the server is asked for a model answer (C4c). */
  add: (asked: string | null, answer: HelpAnswer, pending?: boolean) => number;
  /** Settles a pending exchange with the released model answer, or null to show the curated one. A cleared exchange stays cleared. */
  settle: (id: number, model: ModelAnswer | null) => void;
  clear: () => void;
}

const ConversationContext = createContext<Conversation | null>(null);

/**
 * Spec 053 slice C1b: AI assistance's conversation, held above the pages so it stays while the person moves around the app, as UI slice 3
 * kept it across closing and reopening the drawer. It lives in memory only: "Clear conversation" empties it, and signing out or reloading
 * ends it. Nothing typed is sent, stored or put in the address. It also turns every request to open Help at an article into a visit to the
 * page, carrying the page the person came from.
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const nextId = useRef(1);
  const here = useRef({ pathname: location.pathname, state: location.state as unknown });

  useEffect(() => {
    here.current = { pathname: location.pathname, state: location.state as unknown };
  }, [location.pathname, location.state]);

  useEffect(
    () =>
      onOpenHelp((articleId) => {
        const state: AssistantState = { from: assistantFrom(here.current.pathname, here.current.state), articleId };
        void navigate(ASSISTANT_PATH, { state });
      }),
    [navigate],
  );

  // Nothing carries across accounts: signing out ends the conversation (UI slice 3).
  const signedIn = status === 'signedIn';
  const [wasSignedIn, setWasSignedIn] = useState(signedIn);
  if (wasSignedIn !== signedIn) {
    setWasSignedIn(signedIn);
    if (!signedIn) setExchanges([]);
  }

  const value: Conversation = {
    exchanges,
    add: (asked, answer, pending = false) => {
      const id = nextId.current++;
      setExchanges((before) => [...before, { id, asked, answer, pending }].slice(-HELP_EXCHANGE_LIMIT));
      return id;
    },
    settle: (id, model) => setExchanges((before) => before.map((exchange) => (exchange.id === id ? { ...exchange, pending: false, model } : exchange))),
    clear: () => setExchanges([]),
  };
  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>;
}

export function useAssistantConversation(): Conversation {
  const value = useContext(ConversationContext);
  if (!value) throw new Error('useAssistantConversation must be used inside <AssistantProvider>');
  return value;
}
