# AI assistance asks Help's model route (spec 053 slice C4c)
Date: 2026-12-01

The AI assistance page now asks the server's help lane (`POST /api/v1/help/answer`, C3b) when, and only when, a model could answer: the curated
answer is a good match with at least one article signed by two pharmacists, in English (help-lane.md section 2, HC-D3, HC-D4). The server applies
the same rule again. While it waits, the answer reads "Writing an answer…"; then it shows exactly one answer (C4-D3): the released model answer,
labelled "Written by an assistant from the articles below.", with its sentences, the screens its cited articles link to, and the cited articles with
their signed line; or the curated answer, at once and with no error, after a 503 (Help's model is off everywhere), any other status, a network
failure or 16 seconds without a reply. The page sends only the question and the page the person came from.

Every product article is still a draft, so the page never calls the route today, and the route would answer 503 if it did. Built before C4b (the
backend registering the Bedrock adapter, which waits for C4a), because it depends only on the route C3b already serves; the plan's order of review is
otherwise unchanged. Frontend only; no backend, migration or infrastructure change.
