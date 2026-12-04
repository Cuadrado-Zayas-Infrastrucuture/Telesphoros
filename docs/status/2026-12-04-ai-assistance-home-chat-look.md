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
