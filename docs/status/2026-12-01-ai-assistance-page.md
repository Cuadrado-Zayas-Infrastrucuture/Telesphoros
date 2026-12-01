# Help becomes AI assistance, a page (spec 053 slice C1b)
Date: 2026-12-01

From the founder's request on staging ("instead of help, it should be 'AI assistance' with a chat like we had at home"), decided AI-D1 to AI-D3 as recommended
(plan: `specs/053-help-chat/plan-slice-c1b.md`, in #528). The sidebar's Help is now **AI assistance**, a page at `/assistant` with the old home chat's look:
the conversation in a centred column, a message box at the bottom (Enter sends, Shift+Enter starts a new line, at most 500 characters), and the "Common
questions" and articles for the page the person came from. That page reaches it in the router's state, never the address, and a "Back to" link returns
to it.

It answers exactly as Help did: from the reviewed articles and the glossary, refusing a question about a patient first, taking no action and reading no
patient data. Every answer says "From the reviewed help articles"; only a model's released answer, in C4, will say it was written by an assistant. UI
slice 3's behaviour is kept: the conversation stays for the sign-in session while the person moves around, "Clear conversation" empties it, signing out
ends it, and the command bar, the "Learn why" links and the glossary's handoff open the page at their article. The drawer is gone. `/chat` still goes to
the home (spec 052 RC-D2), and RC-1 holds: the only box for typed questions is on this page.

Five Prompt Kit pieces come back from the repository's history for the page (`components/prompt-kit/`, MIT, no new dependency). Four English strings in
`help.en.json` say "AI assistance" instead of "Help" (all drafts); the help gate's pinned digests are re-pinned from CI. No backend, route, migration,
Spanish text or infrastructure change.
