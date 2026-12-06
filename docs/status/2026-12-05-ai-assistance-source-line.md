# AI assistance stops calling draft articles reviewed (spec 053, AI-D2 amended)
Date: 2026-12-05

Every answer on AI assistance said "From the reviewed help articles" above it, while the article's own foot under it said "Draft: not yet
reviewed by a pharmacist." All 17 help articles are drafts with no signers, so the two lines contradicted each other. The founder agreed to
the fix on 2026-12-05 ("Yes, do 1, 3, 4"). The source line now reads "From the help articles", and the intro says "Answers come from the help
articles". Whether an article was reviewed is said only by its foot: its signers, or that it is a draft (`specs/053-help-chat/plan-slice-c1b.md`,
AI-D2 as amended).

The draft article `how-answers-are-checked` quotes the source line, so its first paragraph changes with it. The help gate's pinned corpus
digest (`apps/ai-service/evals/help/pinned.ts`) is re-pinned from the gate test's own output, and the gate was run before and after the
change. A new unit test fails on the old words. Nothing else changes: answers, refusals, the model route and its label, and the limits. The
landing page's "from reviewed articles" is a separate page and is left for its own change.
