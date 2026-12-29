import { useState, useRef, useLayoutEffect, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  ChatContainerRoot,
  ChatContainerContent,
  ChatContainerScrollAnchor,
} from "./kit/chat-container";
import {
  PromptInput,
  PromptInputTextarea,
  PromptInputActions,
} from "./kit/prompt-input";
import { Message, MessageContent, MessageActions } from "./kit/message";
import { PromptSuggestion } from "./kit/prompt-suggestion";
import { ScrollButton } from "./kit/scroll-button";
import {
  ArrowUp,
  ChevronRight,
  MessagesSquare,
  X,
  ArrowLeft,
  ClipboardList, CirclePause, CalendarDays, Pill, Trash2, History, SquarePen, Maximize2, Minimize2,
} from "lucide-react";

import { ModelPicker, type PickerProps } from "./model-picker";
type Turn = { question: string; answer: string; model: string };
type View = {
  scope: string;
  picker: PickerProps;
  context: string;
  patient: string;
  body: string;
  draft: boolean;
  turns: Turn[];
  suggestions: Array<{ action: string; label: string }>;
  send: (s: string) => void;
  act: (a: string, label: string) => void;
  close: () => void;
  expand: () => void;
  clear: () => void;
  history: () => void;
  start: () => void;
  resumed: boolean;
  temporary: boolean;
  quick: boolean;
};
function Composer({ send, picker, temporary }: Pick<View,"send"|"picker"|"temporary">) {
  const [value, set] = useState("");
  const submit = () => {
    const q = value.trim();
    if (!q) return;
    set("");
    send(q);
  };
  return (
    <footer className="composer">
      <PromptInput
        className="kitInput"
        value={value}
        onValueChange={set}
        maxHeight="min(160px, 21dvh)"
        onSubmit={submit}
      >
        <PromptInputTextarea
          id="askInput"
          aria-label="Ask about this page"
          autoComplete="off"
          placeholder="Ask about this patient…"
          maxLength={240}
        />
        <PromptInputActions className="composerButtons">
          <ModelPicker {...picker}/>
          <button
            type="button"
            className="kitSend"
            aria-label="Send question"
            disabled={!value.trim()}
            onClick={submit}
          >
            <ArrowUp size={20} aria-hidden />
          </button>
        </PromptInputActions>
      </PromptInput>
      <p>{temporary ? "Storage unavailable. New chats may only last this session." : "Saved in this browser. Synthetic data only."}</p>
    </footer>
  );
}
const prompts:Record<string,[typeof Pill,string]>={
  brief:[ClipboardList,"Summarize patient"],
  holds:[CirclePause,"Explain holds"],
  due:[CalendarDays,"Show due follow-ups"],
  review:[Pill,""]
};
function Chat({ view: v }: { view: View }) {
  const [clearing, setClearing] = useState(false);
  const history = v.resumed ? v.turns : v.turns.slice(0, -1);
  const latest = v.resumed ? undefined : v.turns.at(-1);
  const body = useRef<HTMLDivElement>(null);
  // Only pre-rendered local response templates are mounted. User questions remain React text.
  useLayoutEffect(() => {
    if (body.current) body.current.innerHTML = v.body;
  }, [v]);
  const focusLog = useCallback((el: HTMLDivElement | null) => {
    const scroller = el?.querySelector(".pkLog > div:first-child");
    if (scroller instanceof HTMLElement) {
      scroller.tabIndex = 0;
      scroller.setAttribute("aria-label", "Conversation");
      scroller.setAttribute("role", "region");
    }
  }, []);
  return (
    <>
      <div className="aTop">
        <h2 id="aidTitle" tabIndex={-1}>
          <MessagesSquare aria-hidden size={20} />
          Ask Telesphoros
        </h2>
        <div className="chatTools">
          <button id="expandChat" type="button" onClick={v.expand}>
            <span className="growChat" title="Expand chat to full screen"><Maximize2 size={17} aria-hidden/><span>Expand</span></span>
            <span className="shrinkChat" title="Restore previous chat size"><Minimize2 size={17} aria-hidden/><span>Restore</span></span>
          </button>
          {!v.draft && v.turns.length > 0 && (
            <button
              className="icon"
              aria-label="Delete current chat"
              title="Delete current chat"
              onClick={() => setClearing(!clearing)}
            >
              <Trash2 size={17} />
            </button>
          )}
          <button
            className="icon"
            id="closeAid"
            aria-label="Close assistant"
            onClick={v.close}
          >
            <X size={20} />
          </button>
        </div>
      </div>
      <div className="aScope"><span className="chatPatient">{v.patient}</span>Simulated AI<span className="scopeText">{v.context}</span></div>
      {!v.draft && <div className="threadTools">
        <button id="chatHistory" aria-haspopup="dialog" onClick={v.history}><History size={17} aria-hidden/>Chat history</button>
        <button id="newChat" onClick={v.start}><SquarePen size={16} aria-hidden/>New chat</button>
      </div>}
      {clearing && (
        <div className="clearBox">
          Delete this saved chat?
          <button
            onClick={() => {
              setClearing(false);
              v.clear();
            }}
          >
            Delete
          </button>
          <button onClick={() => setClearing(false)}>Cancel</button>
        </div>
      )}
      {v.draft ? (
        <section id="aBody" aria-label="Review draft">
          <button
            className="aBack"
            data-action="start"
            onClick={() => v.act("start", "")}
          >
            <ArrowLeft size={16} />
            Back to chat
          </button>
          <div ref={body} />
        </section>
      ) : (
        <>
          <div className="pkWrap" ref={focusLog}>
            <ChatContainerRoot key={v.turns.length ? "conversation":"start"} initial={v.turns.length ? "instant" : false} aria-label="Contextual chat" className="pkLog">
              <ChatContainerContent className="pkThread">
                {history.map((m, i) => (
                  <div key={i}>
                    <Message className="pkUser">
                      <MessageContent>
                        <span className="sr">You </span>
                        {m.question}
                      </MessageContent>
                    </Message>
                    <Message className="pkBot">
                      <MessageContent className="oldReply">
                        <span className="sr">Telesphoros </span>
                        <span className="modelCredit">{m.model} (simulated)</span>{m.answer}
                      </MessageContent>
                    </Message>
                  </div>
                ))}
                {latest && (
                  <Message className="pkUser">
                    <MessageContent>
                      <span className="sr">You </span>
                      {latest.question}
                    </MessageContent>
                  </Message>
                )}
                {v.resumed ? <p className="pastNotice">Earlier messages are saved copies. New replies use the current chart.</p> : <Message
                  className="pkBot"
                  key={v.turns.length + "-" + v.body.slice(0, 45)}
                >
                  <MessageContent>
                    <span className="sr">Telesphoros </span>
                    {latest && <span className="modelCredit">{latest.model} (simulated)</span>}
                    <div id="aBody" ref={body} />
                  </MessageContent>
                </Message>}
                <MessageActions className={v.quick ? "pkSuggestions quickPrompts" : "pkSuggestions"}>
                  {v.suggestions.map((s) => (
                    <PromptSuggestion
                      data-action={s.action}
                      key={s.action}
                      className="pkSuggestion"
                      onClick={() => v.act(s.action, s.label)}
                    >
                      {v.quick && prompts[s.action] ? (() => {
                        const [Icon,label]=prompts[s.action];
                        return <><Icon size={18} aria-hidden/><span>{label || s.label}</span></>
                      })() : s.label}
                      <ChevronRight size={16} aria-hidden />
                    </PromptSuggestion>
                  ))}
                </MessageActions>
                <ChatContainerScrollAnchor />
              </ChatContainerContent>
              {!!v.turns.length && <ScrollButton
                className="pkScroll"
                aria-label="Jump to latest message"
              />}
            </ChatContainerRoot>
          </div>
          <Composer send={v.send} picker={v.picker} temporary={v.temporary} />
        </>
      )}
    </>
  );
}
const root = createRoot(document.getElementById("aid")!);
Object.assign(window, {
  kitRender: (v?: View) =>
    flushSync(() => root.render(v ? <Chat key={v.scope} view={v} /> : null)),
});
