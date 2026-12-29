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
  RotateCcw, Maximize2, Minimize2,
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
};
function Composer({ send, picker }: Pick<View,"send"|"picker">) {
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
          placeholder="Ask about this page…"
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
      <p>Preset answers only. Use synthetic data.</p>
    </footer>
  );
}
function Chat({ view: v }: { view: View }) {
  const [clearing, setClearing] = useState(false);
  const history = v.turns.slice(0, -1);
  const latest = v.turns.at(-1);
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
              aria-label="Clear chat"
              title="Clear chat"
              onClick={() => setClearing(!clearing)}
            >
              <RotateCcw size={17} />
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
      <div className="aScope"><span className="chatPatient">{v.patient} · </span>Simulated AI · {v.context}</div>
      {clearing && (
        <div className="clearBox">
          Clear these messages?
          <button
            onClick={() => {
              setClearing(false);
              v.clear();
            }}
          >
            Clear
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
            <ChatContainerRoot aria-label="Contextual chat" className="pkLog">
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
                        <span className="modelCredit">{m.model} · Simulated</span>{m.answer}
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
                <Message
                  className="pkBot"
                  key={v.turns.length + "-" + v.body.slice(0, 45)}
                >
                  <MessageContent>
                    <span className="sr">Telesphoros </span>
                    {latest && <span className="modelCredit">{latest.model} · Simulated</span>}
                    <div id="aBody" ref={body} />
                  </MessageContent>
                </Message>
                <MessageActions className="pkSuggestions">
                  {v.suggestions.map((s) => (
                    <PromptSuggestion
                      data-action={s.action}
                      key={s.action}
                      className="pkSuggestion"
                      onClick={() => v.act(s.action, s.label)}
                    >
                      {s.label}
                      <ChevronRight size={16} aria-hidden />
                    </PromptSuggestion>
                  ))}
                </MessageActions>
                <ChatContainerScrollAnchor />
              </ChatContainerContent>
              <ScrollButton
                className="pkScroll"
                aria-label="Jump to latest message"
              />
            </ChatContainerRoot>
          </div>
          <Composer send={v.send} picker={v.picker} />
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
