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
| Empty screen | Title, intro, grid of questions, articles | Mascot, "Welcome, name.", the centred heading with its last word in the signal colour and the signal rule, the intro, then "For this page": the page's questions and articles as one list (section 8) |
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
words. Section 7 adds "More for this page"; section 8 removes "Common questions", the hidden heading over the question buttons, with them.

## 5. Checks

- `AssistantPage.test.tsx`: the welcome (mascot, greeting with and without a name, heading), the heading kept for screen readers once a
  question is asked, the bubble carrying no visible name, the round Send button, the compact box (section 6), the one list with the
  questions first, its first three rows, "More for this page", no article a question opens, and rows in the regular weight ending in
  arrows (sections 7 and 8), and the existing cases.
- The frontend lint, tests and build in a sealed sandbox job; the local loop by `tele_loop.py <worktree> pr`.
- Screenshots before and after at 1280 and 375 px, light and dark, for the founder before any push.

## 6. The compact box (2026-12-05)

The founder, on the first before and after screenshots: "chat box looks too big, can you make it smaller just like claude's?", then "Yes,
go" to this change. At rest the box held two lines of 14 px text, a row of its own under them for the 44 px round button, and, while it had
the focus, a ring drawn 2 px outside it.

| Part | Before | After |
|---|---|---|
| Text at rest | Two lines at 14 px | One line at 16 px (`rows={1}`, the 44 px control height), growing with the text up to eight lines (`field-sizing: content`), then scrolling |
| Send | A 44 px teal circle | A 32 px teal circle inside the same 44 px target (a ghost button around it), so every control stays a 44 px target |
| Focus | A 2 px ring 2 px outside the box | The border in the focus colour with a soft halo; a transparent outline for forced-colours mode, which draws no box shadows |
| Box padding | 0.6rem, 0.9rem on the left | 0.25rem, 0.75rem on the left: the text and the button carry their own space |

16 px text also keeps Safari on an iPhone from zooming the page in when the box is tapped. A browser without `field-sizing` keeps the one
line and scrolls it. The width, the round teal button, the welcome and everything in section 3 stay as they are.

Measured in the browser on 2026-12-05, at 1280 and 375 px: 128.8 px tall at rest before, 98 px after. A long question takes the box to
146 px at 1280 px (three lines) and 218 px at 375 px (six lines), where before it stayed at 128.8 px and scrolled.

## 7. Fewer articles at first, and rows that look like they open (2026-12-05)

The founder, asked what else could be improved: "Yes, do 1, 3, 4". Item 3 was to fit the welcome on one screen, item 4 to make the article
rows look like they open; item 1, the source line, is a change of its own. Before anything was asked, "For this page" listed every article
for the page under the questions, 9 to 12 on the home and patient pages for the clinical roles, and the list ran under the docked box. The articles came in the
file's order, so the two about AI assistance itself led on every page, and a page's own article could be sixth (Settings, Usage).

| Part | Before | After |
|---|---|---|
| Order | The file's order | The page's own articles first, then those on every page, each group in the file's order (`articlesForPage`) |
| How many | All of them | The first 3, then "More for this page", which shows the rest and goes; the focus moves to the first article it added |
| A row | A ghost button with its title | The title and an arrow (›) at its end; screen readers skip the arrow, so a row is named by its title alone |

The arrow is on every list of articles to open: "For this page", "Also in the help articles" under an answer, and the closest articles when
none answers exactly. The two lists under an answer keep their order, as `answerFor` is unchanged. Whether the welcome now fits on one
screen at 1280 and 375 px is measured in the browser before any push.

Measured on 2026-12-05, it did not. With nothing asked, "For this page" still ran 68 px (light) and 48 px (dark) under the docked box at
1280 × 800, with "More for this page" under it, and 131 and 111 px at 375 × 812, down from 432, 412, 495 and 475 px. Section 8 finishes the
job.

## 8. One list, questions first, and less text (2026-12-05)

The founder, shown those measurements and three ways on: "Do A but make sure it doesn't look to crowded with text". The welcome had grown
past the home chat's. The old one held one row of at most two buttons and one line of text (`b1c7202b^`); this one adds the intro, the
question buttons (two rows at 1280 px, three at 375 px) and the list. With a page's own articles first (section 7), the questions also
repeated the articles under them: on the home page, "What does a held result mean?" stood over "What a held result means", and "How do
follow-ups work?" over "Follow-ups".

| Part | Before | After |
|---|---|---|
| The questions | Centred outline buttons with an ↗, above the list | The first rows of "For this page", each asked when chosen (`AssistantForThisPage`); `PromptSuggestion` goes |
| Repeats | An article listed under the question that opens it | Left out: an article `answerFor` quotes for one of the questions, the same rule the question is answered by |
| A row | The button's semibold, as bold text | The regular weight, the arrow in the muted colour (`HelpListRow`, under an answer too) |
| Room under the intro | 24 px | 32 px |
| Shown at first | The first 3 articles | The first 3 rows; "More for this page" as in section 7 |
| Opened from no page it knows (after a reload) | The two questions every page falls back to as buttons, and "No article is written for this page yet. Ask a question below to search them all." | The same two questions as the list's rows, without the sentence, which now shows only for an empty list |

The intro keeps its words: they are AI-D2's (plan-slice-c1b.md section 4), and item 1's branch rewrites them. With fewer and lighter lines
the welcome reads as the heading, one short paragraph and one list. Whether it now fits on one screen at 1280 and 375 px is measured in the
browser before any push.

Measured on 2026-12-05, it did. With nothing asked, "For this page" and its "More for this page" end 24 px (light) and 28 px (dark) above the
docked box at 1280 × 800, and 24 and 27 px above it at 375 × 812, where they had run 68, 48, 131 and 111 px under it. The welcome holds 50
words instead of 63, and 5 links and buttons with words instead of 8, none of them bold instead of 6.
