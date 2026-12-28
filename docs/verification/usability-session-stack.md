# Usability session stack (`pnpm demo:session`): verification record

Plan: [usability-session-stack.md](../design/plans/usability-session-stack.md), slice S1, from [its brief](../design/plans/usability-session-stack-s1-brief.md). The change was written by an AI agent (Claude Code). Everything below ran on 2026-12-22 in sealed, offline `opensandbox-pilot` jobs (Linux, Node 22.24.0, PostgreSQL 16.15, Moto 5.2.7), on the image whose lockfile matches this branch.

**Nobody has looked at this stack on a screen.** The jobs have no browser, so every check reads the API's answers.

## Start, use, stop, start again

`pnpm demo:session` ran in a terminal, as a moderator would run it.

| Step | Result |
| --- | --- |
| Start and seed | ready in 24 s, build included, with one ready line |
| Used as alice through the API | uploaded a report for SYN-2041 (task 1); recorded a deferral for SYN-204 and a follow-up linked to it (task 7) |
| Listening addresses | all six services on 127.0.0.1 only |
| Ctrl+C | stopped in 5.5 s; run directory gone, no process left |
| Second start | the 25 seeded patients; nothing of the first session's upload or follow-up |
| Ctrl+C five seconds into a start | stopped; nothing left |
| API killed during a session | the whole session stopped with exit code 1; nothing left |
| Port 3010 already in use | refused, naming the port and its setting |

At first Ctrl+C took 20 s, because a leftover timer kept the launcher alive after its services had ended. That is fixed, and 5.5 s is the time after the fix. Five of those seconds are the API's own shutdown pause.

## The CI test

`pnpm test:session` passed, 11 of 11. As alice, it checks:

- **Task 10:** the home lists' own requests give the follow-up overdue (SYN-611), the one due today (SYN-612) and the held result (SYN-613). Since 2026-12-28 it also expects SYN-204, whose report was evaluated with one drug held ([record](held-results-inside-reports.md)).
- **Task 11:** the `GENEA` card of SYN-307 carries one notice, for hydralazine, whose source is exactly `SYNTHETIC TEST FIXTURE - not FDA content`.
- **Task 12:** checking lisinopril answers `no-guideline-loaded`, and no table gains a row, except the three that record access on every request, reads included.
- **The rest of the data list:** 25 patients on more than one page, one with 20 results, and SYN-204's recommendation, held result and medication with no guideline.
- **Safety and teardown:** the refusals; no private key in the run directory; after the stop, no run directory, no open port, and the committed fixture unchanged.

## Broken on purpose

Each break was made alone, run and restored. All 14 turned the test red.

| Break | What failed |
| --- | --- |
| Overdue follow-up moved to the future; the held report reviewed | task 10 |
| Modifier listed against `GENEB`; source text changed in the copy | task 11 |
| Drug check answers another word; every request stores an extra row | task 12 |
| Nine reports for SYN-520 instead of ten, so 18 results | data list |
| Run directory kept; Moto left running | teardown |
| A private key written to the run directory | key check |
| The launcher writes over the committed fixture | fixture check |
| Refusal of real settings removed | refusals |
| Copy left as `synthetic: true`; only one signature | the API refuses the list, so the session does not start |

## Repository checks

On the committed files: `test:ci-config` 267 of 267, `test:scripts` 86 of 86, `test:infra` 621 of 621, and the format check passed. The first run of `test:ci-config` failed one test: the investor demo guard's self-test edits the first `LOCAL_PG_BIN:` line in the workflow, which had become the new step's. The new step now sets that value in its command, and the guard is unchanged.

## A gap in the build

A **withdrawn result** (task 6) cannot be created through the API's routes in this build. Only the lab-report pipeline can withdraw one, and the API refuses that pipeline beside the synthetic assessment. The seed does not work around it, the launcher says so at each start, and the protocol skips task 6.

## Not run

- No person has opened the screens, and no browser test covers this stack. The screens' own browser suites run on other data.
- The command has not run on macOS, where a moderator would use it.
- Task 8, where the moderator blocks the follow-up save, was not tried.
- Hosted CI had not run when this was written.
- The backend and frontend test suites: no application code changed.
