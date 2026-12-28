# Held results inside an evaluated report: verification record

Spec: [`specs/049-worklist-home/spec.md`](../../specs/049-worklist-home/spec.md), amended on 2026-12-28. The change was written by an AI agent (Claude Code). Everything below ran in sealed `opensandbox-pilot` jobs, on the image whose lockfile matches this branch: the server part on 2026-12-22, the screens on 2026-12-28 after `main` was merged in.

## Red first

| Tests | Against the unchanged code |
| --- | --- |
| Server and shared types | 6 failed as intended (5 backend, 1 shared types) |
| Six frontend test files | 9 of 68 failed as intended. On the new screens all 68 passed |

Two new frontend tests passed on the old screens, because they guard cases the old screens already refused. Both were broken on purpose afterwards (HR-8, HR-10).

## What ran on 2026-12-28

| Check | Result |
| --- | --- |
| Build, typecheck of every package, format, frontend and backend lint, page chunks and structure | passed |
| Frontend unit tests | 128 files, 1,425 tests passed |
| Frontend script and brand tests | 65 passed |
| Shared types; CI-config tests; repository script tests | 281; 267; 100 passed |
| The three backend files that cover this change, with PostgreSQL and S3 | 86 passed |
| `pnpm test:session` | 11 passed. Home's own request lists `SYN-204` (one drug held) and `SYN-613` (held as a whole) |
| Browser test files | listed by Playwright without an error (274 tests). **Not run** |

## The full backend suite

It ran on 2026-12-22, before `main` was merged in, with PostgreSQL and S3: 4,979 passed, 2 skipped, 1 failed. The failure was a test that expected the exact old filter (`knowledge-diff.spec.ts`). It was updated, and it passes in the 86 above. **The full suite has not been run again since**; the hosted checks do that.

## Broken on purpose

HR-1 to HR-10 in the [breakage catalogue](breakages.md) are the rules of this change. All ten were caught on 2026-12-28, and so were the eight older entries for the same screens and route that need no browser (W1-1, 2, 4 and 5, W2-1 to W2-4).

On 2026-12-22, 12 breaks of the server rules were run by hand: 11 were caught. The one that survived removes the tenant condition from the inner lookup of held results. The outer query already limits the list to the tenant, so the result does not change. The condition stays as a second safeguard.

## Not run

- **No browser in the sealed jobs.** The hosted jobs run the browser tests. `worklist-home.spec.ts` now uses a report with one drug held.
- W2-5 needs a browser.
- No pharmacist or physician has tried it.
