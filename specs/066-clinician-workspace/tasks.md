# Tasks: the clinician workspace

From [plan.md](plan.md). **Do not start until the founder approves the plan.** Do one slice, open its draft pull request, then stop.

Every slice starts and ends the same way:

- **Start**: branch off fresh `main`; re-read the files the plan names; report anything in the spec that no longer matches the code before writing code.
- **End**: run the plan's verification for that slice; add the `docs/status/` fragment; open a draft pull request with the template headings; stop.

## S1: lab orders

- [x] T101 Write A1 as a failing test, API and Home. Show it failing on `main`.
- [x] T102 Add `open`, `mine`, `offset` and the 400 for `open` with `status`. Test that a call without them answers as before.
- [x] T103 Group, count and order in SQL and in memory. Test A2 and A3 on PostgreSQL.
- [x] T104 Add the strict client schema and reader. Point `HomeLabOrders` at it. A1 passes.
- [x] T105 Build `/lab-orders`: groups, both filters, paging, loading, empty, failed and switched-off states, role guard.
- [x] T106 Add the side menu item. Browser test at 375 and 1280 px with axe. *Results: [verification record](../../docs/verification/lab-orders-page.md).*

## S2: patient page

- [x] T201 List every section, action and inbound link on today's patient page. Put the table in the pull request.
- [x] T202 Write the link map and its test (A4).
- [x] T203 Build the tabs with keyboard support; keep visited tabs mounted (A6).
- [x] T204 Split `GenomicCheckRow` content from its card. Existing tests pass unchanged.
- [x] T205 Build the medicine list: four groups and the words of section 5.2 (A5). Break CW-4 and show the test failing.
- [x] T206 Build the open medicine, the several-results case and the small-screen view with focus.
- [x] T207 Move the remaining sections into their tabs. Tick off the T201 table.
- [x] T208 Remove the sticky bar and at-a-glance row. Browser tests: 20 medicines, identity unknown, each role (A7). *Results: [verification record](../../docs/verification/patient-page-tabs.md). The browser tests are written but run only in hosted CI.*

## S3: decision beside the medicine

- [ ] T301 Share the follow-up hand-off between both places.
- [ ] T302 Open `DecisionPanel` under the medicine. Test stale results, 409 and an unconfirmed save (A8).
- [ ] T303 Add "Next: MEDICINE" and "Back to worklist".
- [x] T304 Shorten the side menu as CW-D6 decides. Every removed item is still reachable; test it. Built early, with the simpler Home (spec 9.1).

## S4: request records

- [ ] T401 Write the shared Zod contracts, with the shape rules of section 8.2.
- [ ] T402 Write the migration pair, trigger checks, grants and ledger event type. Register the table in every catalog.
- [ ] T403 Build the module: list, create, add entry, open list. In-memory and PostgreSQL.
- [ ] T404 Test roles, another tenant (404), references from another patient, repeat request, changed repeat (409), stale version, and two writers at once (A10).
- [ ] T405 Test A11 and the no-import rule in both directions.
- [ ] T406 Test redaction, and that no text reaches the ledger or logs.
- [ ] T407 Test the down migration, empty and with rows.

## S5: note to the prescriber

- [ ] T501 Put the words in one table. Record one founder's signature (CW-D8).
- [ ] T502 Build the note: fixed block, own words, reminder, copy, record, Retry (A12).
- [ ] T503 Build the reply and the filled-in decision (A13, A14). Test all four replies, and Cancel.
- [ ] T504 Show "Waiting for a reply" in the list; add ask again and withdraw.
- [ ] T505 Add the working view preference and Settings control (A9).
- [ ] T506 Browser test of the whole flow for one medicine, then the next.

## S6: asking the lab

- [ ] T601 Record one founder's signature on section 7's wording (CW-D8).
- [ ] T602 Build the Lab tab's conversations, starter messages and answers.
- [ ] T603 Add "Ask the lab" to the three places; open the existing thread when there is one (A16).
- [ ] T604 Show the next step for each answer. Prove the hold does not move (A15).
- [ ] T605 Add the Home lines for unanswered requests, prescriber and lab.
- [ ] T606 Open the Lab tab to reviewers without order creation or ingestion. Test both roles.

## S7: locations

- [ ] T701 Write the migration pair, tenant checks and admin routes.
- [ ] T702 Ask for a location on new orders once one exists; let a clinician set a missing one.
- [ ] T703 Add the filter and "My locations" preference. Test A17, and that the filter never returns 403.
