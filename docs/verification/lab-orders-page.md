# Lab orders page (spec 066 S1): verification record

Spec, plan and tasks: `specs/066-clinician-workspace/`. The change was written by an AI agent (Claude Code). Except for the hosted CI section, everything below ran in sealed `opensandbox-pilot` jobs on 2026-12-21 and 2026-12-22, on the image whose lockfile matches this branch.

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

## Hosted CI and the browser tier

Hosted CI ran on commit `51f106c2` on 2026-12-22 ([run 51061783101](https://github.com/Cuadrado-Zayas-Infrastrucuture/Telesphoros/actions/runs/51061783101)). Every job that ran passed. The browser jobs' logs show:

| Job | Whole suite | `lab-orders.spec.ts` |
| --- | --- | --- |
| `browser-mobile`, 375 px | 131 passed, 4 skipped | 4 of 4 passed |
| `browser-desktop`, 1280 px | 133 passed, 2 skipped | 4 of 4 passed |

The four tests are: an order made through the real API appears on the page and under Ordered by you, and Home shows its total; the page in the light and in the dark theme, each with every group, no sideways scroll, 44 px targets and no WCAG A/AA violation found by axe; and opening an order by keyboard, with focus following on a small screen. The changed menu test in `workspace-home.spec.ts` passed at both widths. The late, failed and draft orders in the browser come from a fixture, because the API cannot create them yet.

## Not run

- No person has reviewed the page by eye. Hosted CI keeps screenshots only of failures.
- The browser tests were not broken on purpose, as the tests above were.
- The worker tier: no worker input changed.
- Nothing was tried on staging or in AWS.
