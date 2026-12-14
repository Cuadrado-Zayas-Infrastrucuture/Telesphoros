# help-content

Reviewed help content that the screens and the help assistant share, so they cannot say different things (spec 044 slice B part 2,
decisions B-D4 and B2-D1; spec 051 for the help articles). **Synthetic data only.** It is general education, the same for every patient and never about one patient.

- `src/glossary.en.json`: the glossary. Each entry is `draft` until a pharmacist has reviewed it (single-pharmacist governance, signed
  packet 2026-12-14). Then its `status` becomes `signed` and `signedBy` names them, with the date. This is a recorded sign-off, not a
  cryptographic signature. The screen shows on each entry who signed it, or "Draft: not yet reviewed by a pharmacist."
- `src/glossary.ts`: the schema. A file that breaks a rule is refused when it is loaded.
  - A signed entry names at least one pharmacist, and a draft names nobody.
  - No id is used twice, and no alias belongs to two entries.
  - No field the schema does not know is allowed.
- `glossaryEntryFor(text)`: the entry whose alias is exactly that screen string, ignoring letter case and repeated spaces. Nothing is
  guessed.

To change an entry, edit its `body` and `aliases`. When a pharmacist has reviewed it, set `status` to `signed` and add them to
`signedBy`. `pnpm --filter @telesphoros/help-content test` holds the rules. The frontend reads this package from source, with no build
step. The Spanish file (`glossary.es.json`) waits for the founders' text.

## Help articles (spec 051)

- `src/help.en.json`: the help panel's articles, and the sentence shown instead of any search when a question is about a patient (spec 051
  section 5). Each article and that sentence are `draft` until a pharmacist signs them, under the same rule as the glossary (H-D1).
  - Each article lists the screens it belongs to and the roles it is for (`"all"` or a list).
  - Its paragraphs are plain text, and its links name an app screen with no parameter (`HELP_SCREENS`).
  - It never speaks about a patient, recommends nothing, and never reassures ("safe", "no interaction", "not affected", "none"); the signed
    held article's "does not mean the medication is safe" is the anti-reassurance exception the test strips.
- `src/help.es.json`: the Spanish, empty until the founders write it (spec 050). Nothing is machine translated, and each Spanish article must
  have an English article with the same `id` (`untwinnedIds`).
- `src/help.ts`: the schema. A file that breaks a rule is refused when it is loaded.
- No policy is quoted until it is published (H-D2).

## Help's engine (spec 053 slice C2a)

`src/engine/` holds the code that decides Help's answer, so the browser and the help lane on the server use the same rule:
- `search.ts`:
  - `isPatientQuestion`, the refusal rule (spec 051 section 5);
  - `searchHelp` and its scoring (section 4);
  - `articlesFor`, `visibleTo` and `helpScreenOf`.
- `answer.ts`: `answerFor`, which refuses first and only then searches (spec 053 C1). The model path in `apps/ai-service` falls back to
  it (spec 003, [help-lane.md](../../specs/003-llm-harness/help-lane.md)).

These are pure functions with no model, request or storage, and their tests are beside them. Roles are plain strings. The frontend
re-exports these functions from `src/lib/helpSearch.ts` and `src/lib/helpConversation.ts`, and its `helpEngine.test.ts` fails if a copy
appears there.
