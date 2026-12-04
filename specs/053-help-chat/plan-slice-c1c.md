# Plan: spec 053, slice C1c, AI assistance takes the home chat's look

**Status**: **Decided by the founder on 2026-12-04.** Front end only.

**Input**: The founder, 2026-12-04, about `/assistant` on staging (`f1bb7020`): "Ai assiatance looks trash, i want the AI chat UI we had
before", then "i want home chat as the new AI assistance".

## 1. What went wrong in C1b

C1b's plan promised "the conversation in a centred column, a large message box at the bottom", and its status note says the page has "the
old home chat's look". It brought back five Prompt Kit pieces but not the home chat's stylesheet (`styles/one-screen.css`, deleted on
2026-12-01 by #525) or its welcome (`workspace/ConversationWelcome.tsx`, removed by spec 052 RC1b). The page was built as a document instead:
a page title and intro paragraph, a grid of question buttons, a bordered box with a text "Send" button, a tinted "You" block and a bordered
card for every answer.

## 2. What changes

The page is drawn as the home chat was before spec 052 RC1b removed it (`b1c7202b^`, specs 024, 038, 041 and 043):

| Part | Before (C1b) | After (C1c), from the home chat |
|---|---|---|
| Frame | Document column, max 48rem | `chat-home`: a 42rem centred column filling the window, the message box docked at its bottom |
| Empty screen | Title, intro, grid of questions, articles | Mascot, "Welcome, name.", the centred heading with its last word in the signal colour and the signal rule, the intro, the questions as buttons, then the articles for this page |
| Message box | Bordered box, shadow, a text "Send" button | `one-screen-box`: rounded 1.25rem, no inner border, a round send button with an arrow (named "Send") |
| The person's message | Tinted block with a visible "You" | A right-aligned bubble (`one-screen-you`, `bg-surface`), no visible name |
| An answer | Bordered card headed "AI assistance" | Plain text in the column, under its source line |
| Once asked | Title and intro stay | The heading goes to screen readers only, as the home chat's did; "Clear conversation" sits beside the back link |

`styles/one-screen.css` returns with only the classes this page uses: the column, the mascot, the signal rule, the bubble, the box and the
dock. `storage-consent.css` still holds the consent bar's rule for `.one-screen-column.sticky`, so the docked box clears the bar again.

## 3. What does not change

- What it answers and refuses, and how: `answerFor`, the refusal before any search, the model route and its 16-second wait (C4c), the
  source line on every answer (AI-D2), the 500-character limit, the 20-exchange limit, the session conversation and Clear.
- Every accessible name the tests and the browser test read: the `main` landmark's level 1 heading "AI assistance", the box "Ask AI
  assistance", the button "Send", the log, the list items "You" and "AI assistance", the region "For this page".
- The help articles (`help.en.json`), so the help gate's digests stay as they are. No backend, route, migration or infrastructure change.
- No paperclip: reports are attached on Attach a report (spec 052 RC-3).

## 4. Words

One new fixed word in `lib/helpWords.ts`: the greeting, "Welcome, {name}." or "Welcome." with no preferred name, the home chat's own
words.

## 5. Checks

- `AssistantPage.test.tsx`: the welcome (mascot, greeting with and without a name, heading), the heading kept for screen readers once a
  question is asked, the bubble carrying no visible name, the round Send button, and the existing cases.
- The frontend lint, tests and build in a sealed sandbox job; the local loop by `tele_loop.py <worktree> pr`.
- Screenshots before and after at 1280 and 375 px, light and dark, for the founder before any push.
