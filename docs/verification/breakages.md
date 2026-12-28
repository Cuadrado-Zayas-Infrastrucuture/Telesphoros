# Deliberate breakages: the catalogue and how to run it

Date: 2026-11-25

Several verification records end with "Open: the breakages". Each slice's plan or spec names a few rules that a test must guard, and
asks that someone break each rule on purpose and watch the guarding test go red. No code runs in a cloud agent session, so those
breakages were never done. This page and `scripts/breakages/` turn them into one list that the founder's sandbox job can run in one go.

## What is here

- `scripts/breakages/catalogue.json`: 100 entries. Each has the rule in plain words, the file, the exact text to find (it must
  occur once), what to put in its place, the command that runs the guarding tests, and the test title expected to go red.
- `scripts/breakages/run.mjs`: applies one entry at a time, runs its command, and always puts the file back. Before the first entry of
  each command it runs that command unbroken (the control); an entry only counts when its control was green.
- `scripts/breakages/catalogue.test.mjs`: part of `pnpm test:scripts`, which CI runs. It fails when an entry's text no longer occurs exactly once
  in its file, or its test file is gone. It applies nothing.
- `scripts/breakages/outcome.mjs`: decides the outcome of a run from its output. Its test, `outcome.test.mjs`, is part of `pnpm test:scripts` too.
- `scripts/breakages/results.json`: written by the runner, never committed (it is in `.gitignore`).

The entries come from: spec 045 slices N2, N3 and N4 (the phenoconversion notices); spec 044 slice B2; spec 049 W1 and W2 (the worklist
home) and its held results as amended on 2026-12-28 (HR); spec 051 H1 and H2 and spec 053 C1 and C2b (Help and its model lane); spec 040 slices B and C (patient search); spec 052 RC1a and RC1b (retiring the chat); and spec 066 S2 (the patient page). The `source`
field of each entry names the plan section it came from; "designed" means the plan named the rule but not the breakage, so the
breakage was written for it. RC1a entries marked "adapted" test the rule as it stands after RC1b removed the drawer.

## How to run it (sealed sandbox only)

The runner edits source files and runs tests, so it runs only inside an OpenSandbox job, never on the host
([agent policy](../ops/agent-policy.md)):

1. `job_start(runtime="telesphoros")`, then `job_upload_repo`.
2. `job_exec`: `tele-services` (PostgreSQL and the S3 emulator, needed by both backend tiers), then
   `pnpm --filter '@telesphoros/backend^...' build`: without the built workspace packages, W1-2 and the `ai-service` entries come back `control-red`.
3. `job_exec`: `node scripts/breakages/run.mjs`. It runs every tier except `browser` and prints a table. `--tier`, `--id` and `--list`
   narrow or list it.
4. Copy the table into the results below, then `job_end`.

Exit code 0 means every entry was caught. Anything else is a finding to look at, not a failure to retry.

| Tier | Entries | Needs |
| --- | --- | --- |
| `frontend-unit` | 59 | Nothing beyond the image |
| `backend-memory` | 11 | `tele-services` running: the backend's Jest setup connects to PostgreSQL even for in-memory tests |
| `package-unit` | 21 | Nothing beyond the image |
| `backend-postgres` | 7 | `tele-services` running |
| `browser` | 2 | Playwright and a browser; the job image may not have one. Run with `--tier browser` where a browser exists, or leave for CI on a branch |

## What each outcome means

| Outcome | Meaning |
| --- | --- |
| `caught` | The command failed and the expected test is named on a line that marks a failed test (`✕` or `●` in Jest, `×` or `FAIL` in Vitest, `✘` or a numbered heading in Playwright). The rule is guarded. |
| `SURVIVED` | The command passed with the rule broken. No test guards the rule: a gap to fix with a test. |
| `red-elsewhere` | It failed, but the expected test is not among the failures: it passed, or never ran. Read the tail in `results.json`: often still a catch by another test, sometimes a type or compile error that hides the real question. |
| `control-red` | The command was already red unbroken. Fix that first; the entry says nothing yet. |
| `find-matches-N` / `file-missing` | The code moved since the entry was written. Update the entry (see "When the code moves"). |

Expected survivor, named in advance: **W1-5** (another tenant's held evaluations). Removing the tenant condition from the query may
still be hidden by row-level security, which is the point of having both. A survivor there says the query alone is not what keeps
tenants apart, not that tenants leak. Run on 2026-12-22, it was caught: the guarding test reads as a superuser, whom row-level security does not
limit, so the query's own condition is what it checks.

## When the code moves

`pnpm test:scripts` names each entry that no longer fits. Find where the rule lives now (`git log` on the old file) and update `file`, `find`,
`replace`, `command` and `expectRed`; then run the entry in a sandbox job and see it caught. If the rule itself is gone, remove the entry and say why
here. Do not point an entry at an easier line only to turn it green: a breakage that survives is a finding.

Removed: **B2-7** ("in the synthetic staging, 'Record a decision' is a disabled button"), 2026-12-22. The founder reversed that rule on
2026-12-13: decisions are on in the synthetic staging ([status](../status/2026-12-13-first-use-severity-1.md), F2).

## Results

The 14 entries repaired on 2026-12-22, C1-6 (added the same day) and 10 others were run that day in sealed jobs, and all were caught. So were the
8 entries of spec 066 S2, B2-8 where its text is now, and N3-3, whose replacement had been invalid code and now hides the line. HR-1 to HR-10
were added and run on 2026-12-28, all caught. The entries with an empty last column have not been run yet: the founder runs them in a sandbox job and fills it in.
All 88 entries that a sealed job can run have been run, and all were caught. Twenty-one were run again on 2026-12-28, because the home, the side menu,
the patient search and the patient page had changed. N3-3 first came back `red-elsewhere`: its replacement was invalid code. It was repaired and now hides
the line. The two entries with an empty last column, B2-10 and W2-5, need a browser and have not been run.

| Breakage | Slice | Tier | Rule | Outcome |
| --- | --- | --- | --- | --- |
| N2-1 | N2 (spec 045) | backend-memory | Only current, active medications can be modifiers on a row; a stopped or non-current one never gives a notice (rule 1, D4, P-D3). | caught, 2026-12-22 |
| N2-2 | N2 (spec 045) | backend-memory | A notice needs the modifier to be listed against a gene the row's matching results used (PN-2). | caught, 2026-12-22 |
| N2-3 | N2 (spec 045) | backend-memory | A row with no matching result has no genes and so no notice, whatever the patient takes (rule 3). | caught, 2026-12-22 |
| N2-4 | N2 (spec 045) | backend-memory | A gene's card carries a notice for every current active medication listed against that gene (rule 4, D9). | caught, 2026-12-22 |
| N2-5 | N2 (spec 045) | backend-memory | With no modifier list loaded the profile says so and carries no notices (rule 7, PN-6). | caught, 2026-12-22 |
| N2-6 | N2 (spec 045) | backend-memory | Each notice carries the list's source locator (table and row) exactly as loaded (PN-7). | caught, 2026-12-22 |
| N3-1 | N3 (spec 045) | frontend-unit | The row says an inhibitor 'lowers' and an inducer 'raises' gene activity (N3-D3). | caught, 2026-12-22 |
| N3-2 | N3 (spec 045) | frontend-unit | Every notice the server sends is shown on the row, in the order sent; none is dropped. | caught, 2026-12-28 |
| N3-3 | N3 (spec 045) | frontend-unit | The coverage line under the medications heading is always shown, 'not checked yet' included (N3-D2, PN-6). | caught, 2026-12-22 |
| N3-4 | N3 (spec 045) | frontend-unit | The gene's card gives each notice's source on the line under it (PN-7). | caught, 2026-12-28 |
| N3-5 | N3 (spec 045) | frontend-unit | A null source row is left out of the evidence's source line, never printed as 'row null' (PN-7). | caught, 2026-12-28 |
| N3-6 | N3 (spec 045) | frontend-unit | The evidence links a notice's source only over https; any other scheme is named but not linked. | caught, 2026-12-28 |
| N4-1 | N4 (spec 045) | backend-memory | A candidate notice with nothing affected is left out (N4-D1, rule 3). | caught, 2026-12-22 |
| N4-2 | N4 (spec 045) | backend-memory | A checked drug the patient already takes gets no candidate notice (rule 8). | caught, 2026-12-22 |
| N4-3 | N4 (spec 045) | backend-memory | A current medication's row never carries candidateNotices; they belong to the ?rxcui= check and, since spec 056, to class peers (rule 1, N4-D2). | caught, 2026-12-22 |
| N4-4 | N4 (spec 045) | backend-memory | The checked drug itself is listed as affected (self: true) when its own results rest on the gene (rule 2). | caught, 2026-12-22 |
| N4-5 | N4 (spec 045) | frontend-unit | When only the checked drug is affected, the screen speaks of its own guidance alone. | caught, 2026-12-28 |
| N4-6 | N4 (spec 045) | frontend-unit | The checked drug's candidate notice puts its source terms and locator under the row's opened evidence (PN-7). | caught, 2026-12-28 |
| B2-1 | B2 (spec 044) | package-unit | A signed glossary entry names at least one pharmacist (single-pharmacist governance, 2026-12-14). | caught, 2026-12-22 |
| B2-2 | B2 (spec 044) | package-unit | A draft glossary entry may not name any signers. | caught, 2026-12-22 |
| B2-3 | B2 (spec 044) | package-unit | Every glossary signature carries a real ISO date. | caught, 2026-12-22 |
| B2-4 | B2 (spec 044) | package-unit | An alias belongs to one entry only, compared ignoring letter case and repeated spaces. | caught, 2026-12-22 |
| B2-5 | B2 (spec 044) | package-unit | A screen string opens a glossary entry only on a whole-alias match; nothing is guessed. | caught, 2026-12-22 |
| B2-6 | B2 (spec 044) | frontend-unit | The glossary drawer says 'Draft: not yet reviewed by a pharmacist.' on an unsigned entry. | caught, 2026-12-28 |
| B2-8 | B2 (spec 044) | frontend-unit | The signed-knowledge label shows only on a row with a result made with the signed knowledge scope. | caught, 2026-12-22 |
| B2-9 | B2 (spec 044) | backend-memory | Each profile result carries its evaluation's stored scope, copied unchanged (B2-D5). | caught, 2026-12-22 |
| B2-10 | B2 (spec 044) | browser | A glossary word on the screen is a 44 px target. | |
| W1-1 | W1 (spec 049) | backend-postgres | The PostgreSQL list really applies the disposition filter. | caught, 2026-12-22 |
| W1-2 | W1 (spec 049) | backend-postgres | The evaluations service passes the disposition parameter on to the ledger read. | caught, 2026-12-22 |
| W1-3 | W1 (spec 049) | package-unit | The disposition parameter accepts only held or evaluated; any other value is a 400. | caught, 2026-12-22 |
| W1-4 | W1 (spec 049) | backend-postgres | meta.total counts the whole filtered set, not the rows on the page. | caught, 2026-12-22 |
| W1-5 | W1 (spec 049) | backend-postgres | Another tenant's held evaluations never appear in the filtered list. | caught, 2026-12-22 |
| W2-1 | W2 (spec 049) | frontend-unit | A reader is not shown follow-ups, and the follow-ups route is never asked for them (WL-6). | caught, 2026-12-28 |
| W2-2 | W2 (spec 049) | frontend-unit | The held-results count is the server's meta.total, never the length of the page (WL-4). | caught, 2026-12-28 |
| W2-3 | W2 (spec 049) | frontend-unit | An empty held-results section says so in its fixed sentence (WL-3). | caught, 2026-12-28 |
| W2-4 | W2 (spec 049) | frontend-unit | If one section fails, the page and the other section stay up (WL-1). | caught, 2026-12-28 |
| W2-5 | W2 (spec 049) | browser | Every control on the worklist, each held-result line included, is a 44 px target (WL-10). | |
| HR-1 | Held results (spec 049) | backend-postgres | held=true finds a drug held inside an evaluated report, not only reports held as a whole. | caught, 2026-12-28 |
| HR-2 | Held results (spec 049) | backend-postgres | The evaluations service passes held=true on to the ledger read. | caught, 2026-12-28 |
| HR-3 | Held results (spec 049) | backend-postgres | Operations counts held results over current evaluations only. | caught, 2026-12-28 |
| HR-4 | Held results (spec 049) | frontend-unit | Home asks for every report with anything on hold, not only the ones held as a whole. | caught, 2026-12-28 |
| HR-5 | Held results (spec 049) | frontend-unit | The held results page asks for the same reports as Home. | caught, 2026-12-28 |
| HR-6 | Held results (spec 049) | frontend-unit | A held line names only the held drugs, never one that is shown. | caught, 2026-12-28 |
| HR-7 | Held results (spec 049) | frontend-unit | A held result whose reason this screen does not know is still listed as on hold. | caught, 2026-12-28 |
| HR-8 | Held results (spec 049) | frontend-unit | An answer with a report that holds nothing is a failure, not a list. | caught, 2026-12-28 |
| HR-9 | Held results (spec 049) | frontend-unit | The patient list marks a patient whose report was evaluated with a drug held. | caught, 2026-12-28 |
| HR-10 | Held results (spec 049) | frontend-unit | Operations still shows its other counts when the API does not send held results yet. | caught, 2026-12-28 |
| H1-1 | H1 (spec 051) | package-unit | An article that says signed names at least one pharmacist, and a draft names none. | |
| H1-2 | H1 (spec 051) | package-unit | The patient-question refusal sentence follows the same signing rule as an article. | |
| H1-3 | H1 (spec 051) | package-unit | Article text is plain: no web address outside links. | |
| H1-4 | H1 (spec 051) | package-unit | An article cannot link to a route that has a parameter, such as the patient page. | |
| H1-5 | H1 (spec 051) | package-unit | No article reassures: none says safe, no interaction, not affected or none. | |
| H2-1 | H2 (spec 051) | frontend-unit | Help checks for a patient question before it searches, and does not search one (spec 053 C1: in answerFor). | |
| H1-1 | H1 (spec 051) | package-unit | An article that says signed names at least one pharmacist, and a draft names none. | caught, 2026-12-22 |
| H1-2 | H1 (spec 051) | package-unit | The patient-question refusal sentence follows the same signing rule as an article. | caught, 2026-12-22 |
| H1-3 | H1 (spec 051) | package-unit | Article text is plain: no web address outside links. | caught, 2026-12-22 |
| H1-4 | H1 (spec 051) | package-unit | An article cannot link to a route that has a parameter, such as the patient page. | caught, 2026-12-22 |
| H1-5 | H1 (spec 051) | package-unit | No article reassures: none says safe, no interaction, not affected or none. | caught, 2026-12-22 |
| H2-1 | H2 (spec 051) | frontend-unit | Help checks for a patient question before it searches, and does not search one (spec 053 C1: in answerFor). | caught, 2026-12-22 |
| H2-2 | H2 (spec 051) | frontend-unit | A refused question shows the fixed refusal sentence from packages/help-content. | caught, 2026-12-22 |
| H2-3 | H2 (spec 051) | frontend-unit | A match is weak when the best result covers fewer than half the words. | caught, 2026-12-22 |
| H2-4 | H2 (spec 051) | frontend-unit | An article is never listed for a role it excludes. | caught, 2026-12-22 |
| H2-5 | H2 (spec 051) | frontend-unit | A quoted article always shows its review line: that it is a draft, or who signed it and when. | caught, 2026-12-22 |
| H2-6 | H2 (spec 051) | frontend-unit | A question about a patient is never sent to the server; only a product question may be. | caught, 2026-12-22 |
| C1-1 | C1 (spec 053) | frontend-unit | The refusal is decided before any search: searching first and refusing only when nothing matches is caught. | caught, 2026-12-22 |
| C1-2 | C1 (spec 053) | frontend-unit | Clear empties the conversation, which otherwise stays while the person moves between pages (UI slice 3). | caught, 2026-12-22 |
| C1-3 | C1 (spec 053) | frontend-unit | Only the last 20 exchanges are kept on screen (C1-D2). | caught, 2026-12-22 |
| C1-4 | C1 (spec 053) | frontend-unit | A chosen article joins the conversation with no message from the person, who typed nothing (C1-D1). | caught, 2026-12-22 |
| C1-5 | C1 (spec 053) | frontend-unit | A blank box sends nothing. | caught, 2026-12-22 |
| C1-6 | C1b (spec 053) | frontend-unit | Signing out ends the conversation, so the next person to sign in finds nothing of it. | caught, 2026-12-22 |
| C2-1 | C2b (spec 053) | package-unit | HC1: a cited passage must be a byte-exact span of the cited article. | caught, 2026-12-22 |
| C2-2 | C2b (spec 053) | package-unit | HC2: a cited article must have been in the prompt. | caught, 2026-12-22 |
| C2-3 | C2b (spec 053) | package-unit | HC3: every meaning-carrying word of a sentence must be in its cited passage (HC-D5). | caught, 2026-12-22 |
| C2-4 | C2b (spec 053) | package-unit | HC4: an answer never names a drug from the bundled list. | caught, 2026-12-22 |
| C2-5 | C2b (spec 053) | package-unit | HC5: an answer never reassures. | caught, 2026-12-22 |
| C2-6 | C2b (spec 053) | package-unit | HC6: an answer has no markup or links. | caught, 2026-12-22 |
| C2-7 | C2b (spec 053) | package-unit | The refusal rule runs before the model: a refused question never reaches it. | caught, 2026-12-22 |
| C2-8 | C2b (spec 053) | package-unit | The model's out-of-scope flag becomes the refusal and never releases anything (HL-D3). | caught, 2026-12-22 |
| C2-9 | C2b (spec 053) | package-unit | Any failing check on any sentence withholds the whole model answer (HL-D1). | caught, 2026-12-22 |
| C2-10 | C2b (spec 053) | package-unit | Outside the evaluation, an article signed by a test signer counts as unsigned (C2-D1). | caught, 2026-12-22 |
| PSB-1 | Patient search B (spec 040) | frontend-unit | On any answer but a 200 the roster's scope sentence never claims that all patients were searched. | caught, 2026-12-28 |
| PSB-2 | Patient search B (spec 040) | frontend-unit | A failed search of the whole list keeps the loaded rows and their filter on screen (the fallback). | caught, 2026-12-28 |
| PSB-3 | Patient search B (spec 040) | frontend-unit | A search text outside the label alphabet is refused in the browser and never sent. | caught, 2026-12-28 |
| PSB-4 | Patient search B (spec 040) | frontend-unit | A new search, or a change of text, aborts the request of the search before it (PS-12). | caught, 2026-12-28 |
| PSB-5 | Patient search B (spec 040) | frontend-unit | A late answer to an earlier search is dropped and never replaces the newer matches (PS-12). | caught, 2026-12-28 |
| PSC-1 | Patient search C (spec 040) | frontend-unit | While a 200 search holds on Attach a report, the picker's choices are the matches. | caught, 2026-12-22 |
| PSC-2 | Patient search C (spec 040) | frontend-unit | The chosen patient stays a choice through a search that does not match it (PS-11). | caught, 2026-12-22 |
| PSC-3 | Patient search C (spec 040) | frontend-unit | Enter in the patient search field searches and never submits the upload form around it. | caught, 2026-12-22 |
| PSC-4 | Patient search C (spec 040) | frontend-unit | On any answer but a 200 the upload picker keeps its loaded choices (the fallback, PS-10). | caught, 2026-12-22 |
| RC1A-1 | RC1a (spec 052) | frontend-unit | The worklist's Attach a report quick action opens the upload page, not the chat (RC-2). | caught, 2026-12-28 |
| RC1A-2 | RC1a (spec 052) | frontend-unit | The Reports page's Attach a report link opens the upload page, not the chat (RC-2). | caught, 2026-12-22 |
| RC1A-3 | RC1a (spec 052) | frontend-unit | The empty report list's Attach the first report link opens the upload page (RC-2). | caught, 2026-12-28 |
| RC1A-4 | RC1a (spec 052) | frontend-unit | Attach a report is a page of its own at /reports/upload (adapted: the drawer no longer exists after RC1b). | caught, 2026-12-22 |
| RC1A-5 | RC1a (spec 052) | frontend-unit | The account menu's Settings entry opens the Settings page at /settings (adapted). | caught, 2026-12-28 |
| RC1A-6 | RC1a (spec 052) | frontend-unit | Settings is a page of its own at /settings (adapted). | caught, 2026-12-22 |
| RC1B-1 | RC1b (spec 052) | frontend-unit | The sidebar has no Chat entry for any role (RC-6). | caught, 2026-12-28 |
| RC1B-2 | RC1b (spec 052) | frontend-unit | An old /chat link or bookmark lands on the home, never on an error (RC-5, RC-D2). | caught, 2026-12-22 |
| RC1B-3 | RC1b (spec 052) | frontend-unit | The home holds no box for typed questions (RC-1). | caught, 2026-12-28 |
| CW2-1 | CW S2 (spec 066) | frontend-unit | A medicine another medicine can change says so on the list, before it is opened (CW-4). | caught, 2026-12-22 |
| CW2-2 | CW S2 (spec 066) | frontend-unit | A recommended medicine that also has a held result says so on the list and when open (CW-4). | caught, 2026-12-22 |
| CW2-3 | CW S2 (spec 066) | frontend-unit | The medicines without a guideline always carry 'This does not mean it is safe.' (CW-2). | caught, 2026-12-22 |
| CW2-4 | CW S2 (spec 066) | frontend-unit | A medicine with something to say is never among those behind 'Show more' (CW-4). | caught, 2026-12-22 |
| CW2-5 | CW S2 (spec 066) | frontend-unit | When the results for drugs off the list cannot be read, the page says so and never looks as if there are none. | caught, 2026-12-22 |
| CW2-6 | CW S2 (spec 066) | frontend-unit | A link to a result that is not stored opens nothing, never another drug's result. | caught, 2026-12-22 |
| CW2-7 | CW S2 (spec 066) | frontend-unit | Changing tab keeps an unsaved form (A6). | caught, 2026-12-22 |
| CW2-8 | CW S2 (spec 066) | frontend-unit | Only results a second person confirmed as this patient's are listed for drugs off the medication list. | caught, 2026-12-22 |

## How this was checked

In the cloud session, without running code: a script read each entry and confirmed that its file exists, that its find text occurs
exactly once, that its command names a test file that exists, and that the expected title occurs in that file. No test was run and
no breakage was applied.

On 2026-12-22, 15 entries no longer fitted the code. Fourteen were repaired and run in sealed jobs on an image whose lockfile matched `main`. For each,
the control was green, the runner said `caught`, and a second pass confirmed that the expected test was itself among the failures. That pass was
needed because the runner only looks for the title anywhere in the output. What changed in meaning:

- **H2-5, H2-6, C1-2 and N4-3** state the rule as it stands now: articles are signed, a product question may go to the server, the conversation stays
  between pages, and class peers carry candidate notices. H2-6 moved from the browser tier to a unit test, so a sealed job can run it.
- **C1-5** breaks the shared input box, not the Help page. Both refuse blank text, so removing the page's check alone changes nothing and
  survives; the box is what decides, and its own test guards it.
