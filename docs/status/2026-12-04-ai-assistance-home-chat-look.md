# AI assistance takes the home chat's look (spec 053 slice C1c)
Date: 2026-12-04

The founder, on the AI assistance page released to staging on 2026-12-03: "i want home chat as the new AI assistance". Slice C1b had said
the page had the old home chat's look, but it brought back only five Prompt Kit pieces, not the home chat's stylesheet or welcome. The page
is now drawn as the home chat was before spec 052 RC1b removed it: a centred column that fills the window; before anything is asked, the
mascot, "Welcome, name.", the centred heading with its last word in the signal colour and the line under it, the intro, the common questions
as buttons and the articles for this page; the person's messages as bubbles on the right; each answer as plain text under its source line;
the rounded box docked at the bottom with a round send button. `styles/one-screen.css` returns with only the classes the page uses (plan:
`specs/053-help-chat/plan-slice-c1c.md`). What it answers and refuses, the model route, the limits, the articles and every accessible name the
tests read are unchanged. Front end only; no API, data, article or clinical logic change.

2026-12-05: the founder found the box too big ("make it smaller just like claude's"). It now rests at one line of 16 px text that grows with
the question, the send button is drawn as a 32 px circle inside its 44 px target, and focus shows as the border in the focus colour with a
soft halo instead of a ring outside the box (plan section 6).

Later on 2026-12-05 ("Yes, do 1, 3, 4"): "For this page" lists the page's own articles before those on every page and shows the first three,
with "More for this page" for the rest, so the welcome is shorter. Every row of articles to open ends in an arrow, so it reads as something
that opens (plan section 7).

Measured in the browser, that still ran under the box at 1280 and 375 px, and the questions now repeated the articles under them. The founder
chose to make them one list ("Do A but make sure it doesn't look to crowded with text"): "For this page" starts with the page's questions,
each asked when chosen, followed by its articles, leaving out any article a question already opens; three rows show at first. The centred
question buttons are gone, the rows are in the regular weight rather than bold, and there is more room under the intro (plan section 8).
Measured the same way, the welcome now ends above the box at both widths, in both themes.
