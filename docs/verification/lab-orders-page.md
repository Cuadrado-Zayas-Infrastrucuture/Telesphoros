# Lab orders page (spec 066 S1): verification record

Spec, plan and tasks: `specs/066-clinician-workspace/`. The change was written by an AI agent (Claude Code). Everything below ran in sealed `opensandbox-pilot` jobs on 2026-12-21 and 2026-12-22, on the image whose lockfile matches this branch. Hosted CI had not run when this was written.

## The defect, shown first

Before the fix, one late open order with 30 newer resulted orders was missing from Home, which said "No open lab orders awaiting results." The API answered 400 to `?open=true&limit=5`, in memory and on PostgreSQL 16.15. The same tests pass after it.

## What ran

| Check | Result |
| --- | --- |
| Build, lint with formatting, typecheck, page chunks, CI-config and infrastructure tests | passed |
| Frontend tests | 127 files, 1,397 tests passed, and 65 script and brand tests |
| Backend, in memory, both shards | 4,184 passed, 791 skipped |
| Backend, PostgreSQL, both shards | 4,861 passed, 114 skipped |
| Backend, PostgreSQL and S3, both shards | 4,973 passed, 2 skipped |

Skipped tests need a service that tier does not start. Every run also leaves out the 5 suites that need the report-reader engine, which is not present in the test image.

## Broken on purpose

Each row is one or more breaks, run and then restored. Red means a test failed, as it should.

| Rule | Breaks | Result |
| --- | --- | --- |
| Which orders are open, which are late, and the rounding (SQL) | 4 | red |
| Counts cover every open order; `mine`; `open` with `status` refused; no `meta` without `open` | 4 | red |
| Earliest deadline first (in memory) | 1 | green at first, because the test's ids rose with its deadlines. The test was corrected, and it is now red |
| Another organization's orders, in memory | 1 | red |
| Another organization's orders, PostgreSQL | 2 | removing the tenant filter alone stays green, because forced row-level security still blocks it; removing both is red |
| The browser asks for open orders and for `mine`, refuses a wrong answer, and tells "switched off" from "failed" | 5 | red |
| Home's total, times in words, group counts, focus, failed state, reviewer links, route and menu roles | 10 | red |

## Not run

- **The browser tier.** `apps/frontend/e2e/lab-orders.spec.ts` (375 and 1280 px, light and dark, axe, 44 px targets, sideways scroll, keyboard) and the changed line in `workspace-home.spec.ts` are written, linted and formatted, but have never been executed. The sandbox has no browser, and agent sessions may not build on the host. So nobody has yet looked at this page in a real browser. Hosted CI runs the tier once the pull request is marked ready for review.
- The worker tier: no worker input changed.
- Nothing was tried on staging or in AWS.
