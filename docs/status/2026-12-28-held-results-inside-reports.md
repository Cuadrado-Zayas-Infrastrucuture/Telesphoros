# Held lists find drugs held inside an evaluated report

Date: 2026-12-28

Home could say "No results are held." while a report had a drug on hold. The lists asked only for reports held as a whole. They now also find a report that was evaluated with at least one drug held, as `SYN-204` is in the usability session data.

- **Server:** `GET /evaluations` accepts `held=true`: held as a whole, or with at least one held result. `disposition` keeps its meaning. No migration.
- **Home and the held results page:** one line per report, naming the held drugs, with the reason and next step in their fixed words. Counts are of reports, and say so.
- **Also fixed:** the count in quick jump, and the "Held" mark in the patient list.
- **Operations:** "Held evaluations" still counts whole reports. A new row, "Held results", counts single held drugs.
- **Unchanged:** the hold rules, clinical logic, roles, stored data and staging.
- **Release order:** publish the API first, then the frontend straight after. A new frontend on the old API cannot load the held lists. An old frontend on the new API cannot load "Evaluation dispositions" in Operations.
- **Open:** the engine evaluates every drug its guidelines cover, not only the ones the patient takes. With real guidelines, a panel that lacks one gene could put most reports on this list. Decide what to do before real guidelines are loaded (rule MD-6).

The rule is in [spec 049](../../specs/049-worklist-home/spec.md), amended on this date. See the [verification record](../verification/held-results-inside-reports.md).
