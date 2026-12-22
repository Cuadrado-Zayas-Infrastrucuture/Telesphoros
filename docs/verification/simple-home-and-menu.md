# Simpler Home, side menu and patient search (spec 066, step 1): verification record

Spec: [`specs/066-clinician-workspace/spec.md`](../../specs/066-clinician-workspace/spec.md) section 9.1. The change was written by an AI agent (Claude Code). Everything below ran in sealed `opensandbox-pilot` jobs on 2026-12-22, on the image whose lockfile matches this branch.

## Red first

The changed tests ran against the unchanged app: 179 tests, 66 failed as intended. Two new tests did not fail there, so each was broken on purpose afterwards (see below).

## What ran

| Check | Result |
| --- | --- |
| Frontend lint, formatting, typecheck, build, page chunks and structure, branding | passed |
| Frontend unit tests | 128 files, 1,409 tests passed |
| Frontend script and brand tests | 65 passed |
| CI-config tests; repository script tests | 267 passed; 86 passed |
| Browser test files | listed by Playwright without an error (274 tests). **Not run** |

The first run failed the typecheck and the structure check (two components in one file). Both were fixed, and the frontend checks ran again on the final code.

## Broken on purpose

Each row was broken, run and restored. Red means a test failed, as it should.

| Rule | Result |
| --- | --- |
| Reports are newest first | red |
| Remove is offered only for an unfinished upload | red |
| Part of a code and Enter never opens a patient | red |
| The code typed in full is listed first | red |
| An Enter is forgotten when the text changes | green at first, because no test covered it. A test was added, and it is now red |
| While the search is waiting, the field says so and claims no result | red |
| One request once the typing stops | red |
| Home says undecided results are not listed | red |
| "All follow-ups" opens the list; an overdue date is marked | red (2 breaks) |
| Quick jump returns focus to a control on screen, and its keys work | red (2 breaks) |

From the breakage catalogue, all 12 frontend-unit entries for these screens were caught (PSB-1, 2, 4 and 5, RC1A-1, 2 and 5, RC1B-1 and 3, W2-1, 3 and 4). W2-4, W2-5 and RC1A-1 first had to be updated for the new code. W2-5 needs a browser and was not run.

## First hosted browser run

The first hosted run passed `browser-mobile` and `browser-desktop`, and failed `browser-demo`: 9 of its 18 tests at each width. `product-demo-e2e` had been missed, and still looked for "Your worklist", a Follow-ups link in the side menu, and "No match among loaded patients". Those tests now follow the new screens; no screen changed. The follow-up tests open the list from Home ("All follow-ups"), and the busy-roster test proves both ways to an old patient: typing, and "More patients".

`main` was merged in the same change. Its new check that catalogue entries still match the code found RC1B-1 out of date on this branch. It was updated, and RC1B-1, RC1B-3, RC1A-1, W2-4 and PSB-1 were run again: all caught.

## Not run

- **No browser in the sealed jobs.** The hosted browser jobs cover 375 and 1280 px, light and dark, keyboard, target size and the accessibility rules.
- The backend tiers: no backend file changed.
- No pharmacist or physician has tried it. The four sessions come after step 3.

## Found, not changed

Fifteen other catalogue entries no longer match their files (N2-5, N4-3, B2-7, W1-1, W1-2, H2-2, H2-5, H2-6, C1-2 to C1-5, C2-1, C2-2, C2-5), so those breaks cannot run. None of those files is touched here.
