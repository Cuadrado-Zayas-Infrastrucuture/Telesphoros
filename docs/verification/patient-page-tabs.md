# Patient page tabs and medicine list (spec 066 S2): verification record

Spec, plan and tasks: `specs/066-clinician-workspace/`. The change was written by an AI agent (Claude Code). Everything below ran in sealed `opensandbox-pilot` jobs on 2026-12-22, on the image whose lockfile matches this branch, with `main` at `72b23d70` merged in. `main` moved to `0cc6e155` afterwards, which changed only the breakage runner, its test and its page; the repository scripts, CI-config and the ten breakages below ran again on that.

## What ran

| Check | Result |
| --- | --- |
| Build with typecheck, lint, formatting, page chunks, brand | passed |
| Frontend tests | 128 files, 1,474 tests passed, and 65 script and brand tests |
| Repository scripts, CI-config | 100 and 267 passed |
| Playwright, `--list` only | the browser tests load; none ran |

## Acceptance

| # | Where it is tested |
| --- | --- |
| A4, old links | `patientTabs.test.ts` (every link), `PatientTabs.test.tsx` (tab and focus), `SignInPage.test.tsx` (the section survives signing in) |
| A5, the list speaks first | `medicineList.test.ts`, `GenomicProfileSection.test.tsx` |
| A6, unsaved forms | `PatientTabs.test.tsx` |
| A7, twenty medicines | `PatientTabs.test.tsx` runs axe in jsdom, which does not measure layout or color. `e2e/genomic-profile.spec.ts` checks 375 and 1280 px, light and dark, by keyboard: **written, not run yet** |

## Broken on purpose

Each rule was broken, the test seen to fail, and the code restored.

| Rule | Breaks | Result |
| --- | --- | --- |
| The list's lines, the not-safe sentence, "Show more", other results, a missing linked result, unsaved forms (`CW2-1` to `CW2-8`) | 8 | red |
| The signed-knowledge label (`B2-8`) and the coverage line (`N3-3`), where they are now | 2 | red. `N3-3` had replaced its line with invalid code, so it proved nothing; it was corrected |
| "Guidelines changed" and "Reports disagree" on the list | 2 | green at first in `medicineList.test.ts`. A test was added, and both are now red |
| Old links, the section after signing in, "Manage medications" opening by itself, the overdue line, "Decision recorded", the fifth group, focus on a small screen | 7 | red |

## First hosted browser run

Run 51144976062 on `c6ae005b` passed `browser-mobile` and `browser-demo`, and failed `browser-desktop`: 134 passed, 1 failed. The failing test looked for the button "What-if sandbox (simulation)" by part of its name. On a wide screen a medicine is open from the start, and its "Simulate stopping this" button also names the sandbox, so two buttons matched. The test now asks for the exact name; the page did not change. Its later steps (sandbox, exports, Genes, Lab) had not run on desktop.

On 2026-12-28 `main` at `b6bee061` was merged in (pull requests 690, 694, 695 and 697), and the checks were run again in a sealed job: build with typecheck, lint and formatting passed; 1,487 frontend tests in 129 files passed; the repository scripts passed (100); the 278 browser tests load; the eight CW2 breakages, B2-8 and N3-3 were caught. CI-config passed 266 of 267 while the other checks ran beside it, then 267 of 267 twice on its own. The one failure was in `.github/ci/service-isolation.test.mjs`, which this branch does not change; its cause was not proven.

## Not run

- The storage browser tests (`storage-e2e`) changed in this slice: no run of them is recorded here.
- No person has seen the page yet. The browser tests check scrolling, target size and accessibility rules, not how it looks.
- The backend tiers: no backend file changed.
- Nothing was tried on staging or in AWS.
