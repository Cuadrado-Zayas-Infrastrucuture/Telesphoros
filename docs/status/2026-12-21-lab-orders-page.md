# Late lab orders are always shown, and lab orders have a page (spec 066 S1)

Date: 2026-12-21

Home read the newest 25 lab orders of any status and kept the open ones, so a late order older than those 25 was neither shown nor counted, and "No open lab orders awaiting results." could be false. Home now asks the API for open orders.

- **API:** `GET /lab-orders` gains optional `open`, `mine` and `offset`. With `open=true` the answer is grouped (needs attention, late or at risk, on track, not submitted), then earliest deadline first, with the total and a count for each group over every open order. `open` with `status` is a 400. A call without the new parameters answers as before.
- **Screens:** Home shows the first five, the server's total and a link to the new `/lab-orders` page, which has the four groups, All / Ordered by you, and paging. "Lab orders" is in the side menu.
- **Roles:** clinicians and reviewers, on Home, the page and the menu. This amends spec 058 rule 2.1 (spec 066 CW-D5). The patient page's lab section is still clinician only, so a reviewer's link opens the top of the patient page.
- **Unchanged:** the database, the clinical hold, order creation, result ingestion and the patient page.
- **Open:** no code path sets an order to `failed` or `draft` yet, so those two groups stay empty, and nothing can clear a failed order. The [verification record](../verification/lab-orders-page.md) names what was not run.
