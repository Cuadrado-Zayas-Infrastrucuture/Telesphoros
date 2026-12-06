# Plan: spec 053, slice C1b, Help becomes "AI assistance", a page with a chat

**Status**: **Decided by the founder on 2026-12-01: AI-D1 to AI-D3 as recommended (section 7). Plan not yet approved.** Plan only: no code
or test change. Read against `main` at `d1116fe2`, after #519 (UI slice 3: Help's session history, starter questions, "Learn why" links and
language).

**Input**: The founder, 2026-12-01, on staging's Reports page: "instead of help, it should be 'AI assistance' with a chat like we had at home."

What changes for the person:
- The sidebar's **Help** becomes **AI assistance**. It opens a **page**, not a side drawer.
- The page looks like the chat the home had before spec 052: the conversation in a centred column, a large message box at the bottom, and
  suggested questions above it before anything is asked.
- It answers exactly as Help does today: from the reviewed articles and the glossary, quoted, with their links. A question about a patient
  gets the same refusal. It takes no action and reads no patient data.
- Each answer says where it came from. Until a model answers (C4), every answer says it is from the reviewed help articles.

This amends spec 053 sections 1 and 2 ("Help becomes the chat, in the drawer") and spec 051 H-D4 (Help in the side drawer). Spec 052 RC-1
still holds: no signed-in page shows a box for typed questions except this one.

## 1. What exists to build on

Read on `main`:
- **The drawer:** `components/help/HelpButton.tsx` (the sidebar entry, which opens the drawer) and `HelpPanel.tsx` (the conversation:
  `answerFor`, up to 20 exchanges). Since #519 the conversation is kept in memory for the sign-in session across closing and reopening,
  a "Clear conversation" button empties it, and signing out unmounts it; nothing is written to storage, the address or the network.
  `HelpAnswer`, `HelpHitList` and `HelpQuote` draw an answer. The panel loads the first time Help opens.
- **Starter questions** (#519, `lib/helpCorpus.ts`): two or three "Common questions" per screen and role, sent through `answerFor`.
- **Language** (#519): `useAppLanguage()` and `helpCorpusFor(language)` prefer founder-written Spanish articles and fall back to English,
  marked `lang="en"`, with a note.
- **The screen an answer is for:** `helpScreenOf(pathname)` in `packages/help-content` maps the page the person is on to one of ten screens,
  which chooses the articles "For this page" and how an answer links.
- **Opening Help at an article:** `requestOpenHelp(articleId)` (`lib/helpEvents.ts`) has 11 callers since #519: the command bar, the
  "Learn why" links on held medication rows, the phenoconversion notice and the decision notice, and the glossary's "Ask Help about this".
- **The fixed words:** `lib/helpWords.ts` (`HELP_WORDS`: "Help", "Close help", "Ask Help", "Read more in Help", "Ask Help about this", the
  refusal fallback and the rest).
- **The old chat's pieces** are in git, removed by spec 052 RC1b and #525: `components/prompt-kit/` (`Message`, `MessageContent`,
  `PromptInput`, `PromptInputTextarea`, `PromptSuggestion`, `ScrollButton`, `Loader`, under prompt-kit's MIT licence).
- **The guards:** `app/retiredChat.test.tsx` holds RC-1, RC-5 and RC-6 (`/chat` goes to the home); `WorkspaceSidebar.test.tsx` lists the
  sidebar's entries; `e2e/help-panel.spec.ts` drives the drawer.
- **The articles that name Help:** 4 places in `help.en.json` ("What Help can and cannot answer" and its body). None in Spanish or the glossary.

## 2. One pull request

| PR | What | Touches |
| --- | --- | --- |
| **C1b** | The page, the sidebar entry, the command bar, the words, the 4 English article strings, and every test that named Help | `apps/frontend`, `packages/help-content` (`help.en.json` only), `docs` |

It merges before C4c, which then connects this page to the route instead of the drawer (plan-slice-c4.md section 6 is amended to say so).

## 3. The page

- **Address:** `/assistant`, loaded on first visit, like every other page. `/chat` keeps going to the home (RC-D2): the old address is
  not reused.
- **The sidebar entry:** "AI assistance", a link with the active state the other entries have, in Help's place. The drawer, `HelpButton`
  and the open-help event go.
- **Which screen it answers for (AI-D1):** the sidebar link and the command bar pass the page the person came from in the router's state,
  never in the address. The page reads its screen from that with `helpScreenOf`. After a reload there is none, and it answers for no screen,
  as the drawer does on an unknown page. A "Back to *that page*" link replaces "Back to home" when a page is known.
- **Before anything is asked:** the intro line, then the suggestions above the message box: #519's "Common questions" for that screen and
  role as chips, and the screen's articles below them, as the drawer shows them now. Choosing one answers as it does in the drawer.
  (Slice C1c makes them one list, the questions first, then the articles none of them opens: plan-slice-c1c.md section 8.)
- **The conversation:** the person's message on the right, the answer on the left, newest at the bottom, a "scroll to latest" button when
  scrolled up. Enter sends; Shift+Enter starts a new line. At most 500 characters, as the server will take (`HELP_LIMITS`). Up to 20
  exchanges, the oldest removed first, with the same notice.
- **Lifetime, as #519 made it:** the conversation is kept in memory for the sign-in session, so leaving the page and coming back keeps
  it; "Clear conversation" empties it; signing out or reloading clears it. Its state moves from the drawer to a provider above the pages.
  Nothing typed is sent, stored or put in the address (C4c later sends the question to the route, as spec 053 already allows).
- **Every "open Help at an article" caller** (the command bar, the three "Learn why" links, the glossary's handoff) opens `/assistant`
  with that article answered and the page it came from, in place of opening the drawer. `requestOpenHelp` keeps its name and signature,
  so those 11 call sites do not change; only what it does changes.

## 4. What an answer shows (AI-D2)

- The answer is drawn as now (`HelpAnswer`: the article's text, its links, its signed or draft line), inside the old chat's message look.
- **A source line on every answer:** "From the reviewed help articles" for every answer this slice produces. C4 adds the other line, "Written
  by an assistant from the articles below.", only on an answer a model wrote and the checks released (FR-H6). No answer is ever labelled as
  written by an assistant when it was not.
- The intro says what the page is: "Ask how something in Telesphoros works. Answers come from the reviewed help articles; questions about a
  patient are not answered here."
- The refusal sentence and its rule are unchanged (spec 051 section 5).
- **Amended 2026-12-05 (AI-D2):** the source line reads "From the help articles" and the intro "Answers come from the help articles".

## 5. Words, code and content

- `lib/helpWords.ts` becomes `lib/assistantWords.ts` (`ASSISTANT_WORDS`): "AI assistance" for the entry and the page title, "Ask AI
  assistance" for the box, "Read more in AI assistance", "Ask AI assistance about this", "AI assistance does not answer questions about a
  patient." for the refusal fallback, and the source line. "Close help" goes with the drawer. Nothing else in the words changes. These are
  English interface words; the language wiring from #519 is unchanged.
- From git, only the prompt-kit pieces the page uses, with their licence file, each with a unit test. No new dependency.
- `HelpPanel`'s logic (exchanges, limit, focus) moves into the page; `HelpAnswer`, `HelpHitList` and `HelpQuote` stay. `ContextDrawer`
  stays for its other users.
- **The 4 English article strings** say "AI assistance" instead of "Help". The articles are all drafts, so no signature is changed; the
  founders sign the new wording. The help gate's pinned corpus digest changes in the same PR, and the gate reruns (R3).
- The Spanish file is not touched (spec 050 R7).

## 6. Tests

- **Unit:** the page (suggestions for a known and an unknown screen, sending, Enter and Shift+Enter, the 500 limit, the 20 limit, the
  refusal, choosing a suggestion, the source line on every answer, nothing in the address, kept when leaving and returning, Clear, gone
  after sign-out, the Spanish fallback note); the sidebar entry; the command bar and each "Learn why" caller opening the page at its article.
  #519's `HelpPanel.test.tsx` cases move to the page's test, each named in the PR.
- **RC-1 and RC-6, by hand** (`retiredChat.test.tsx`): `/assistant` is the only page with a typed-question box, for every role; `/chat` still
  goes to the home.
- **Browser:** `e2e/help-panel.spec.ts` becomes `e2e/ai-assistance.spec.ts`: from the Reports page, open AI assistance, see the Reports
  suggestions, ask, see the answer and its source line, refuse a patient question, go back to Reports.
- Every test that names "Help", "Close help" or "Ask Help" is updated, each listed in the PR.

## 7. Decisions for the founder

- **AI-D1. Where it lives.** **Decided 2026-12-01: as recommended (a full page, like the old chat).**
  - **Recommended:** a page in the sidebar with the old chat's look, which knows the screen the person came from.
  - **Alternative:** keep the drawer and restyle it, so the person never leaves their page.
- **AI-D2. The name before a model answers.** **Decided 2026-12-01: as recommended ("AI assistance" now, with honest labels).**
  - **Recommended:** "AI assistance" now; every answer says it is from the reviewed articles until a model wrote it (R4).
  - **Alternative:** "Assistant" now, renamed when the model answers.
  - **Amended 2026-12-05 by the founder ("Yes, do 1, 3, 4"):** every answer says it is from the help articles, not the reviewed ones. All 17
    articles are drafts, and each answer's own foot says "Draft: not yet reviewed by a pharmacist.", so the word contradicted it. Whether an
    article was reviewed is said only by its foot: its signers, or that it is a draft. The article that quotes the line
    (`how-answers-are-checked`) says the same, and the help gate's pinned corpus digest changes with it.
- **AI-D3. What it may do.** **Decided 2026-12-01: as recommended (explain the product only).**
  - **Recommended:** as Help and spec 053: explains the product, refuses patient questions, links to screens, takes no action.
  - **Alternative:** actions like the old chat's attach, which would reopen spec 052 and need its own spec.

## 8. What does not change

- The engine, the refusal rule, the articles' meaning, the help lane and its checks, the route and its switch.
- The home: still the worklist, with no question box (RC-1).
- Attaching a report: still the "Attach a report" page.
- The Spanish articles.

## 9. Risks

- **Leaving the page to ask.** The drawer answered without leaving the screen; the page does not. That matters most for #519's "Learn
  why" links on a patient's page: following one now leaves the patient. The "Back to" link returns to that patient's page, and the
  suggestions stay for their screen.
- **The name says AI before any model answers.** The source line on every answer says what it is (AI-D2), and its test fails if any answer
  lacks it.
- **Code returning from git.** Only the pieces used come back, each tested, under their recorded licence.

## 10. How this plan was checked

Read from `main` at `d1116fe2`: spec 053, spec 052 (RC-1, RC-D2), #519's status note, `components/help/` (`HelpButton.tsx`,
`HelpPanel.tsx`), `lib/helpEvents.ts`, `lib/helpWords.ts`, `lib/helpCorpus.ts`, `components/layout/WorkspaceSidebar.tsx` and `CommandBar.tsx`, `app/retiredChat.test.tsx`,
`packages/help-content/src/engine/search.ts` (`helpScreenOf`) and `help.en.json`, and the removed `components/prompt-kit/` in git (#525).
No code ran.
