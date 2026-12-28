# A read that lists the results still waiting for a clinician's decision

Date: 2026-12-22

`GET /api/v1/evaluation-results/undecided?page&pageSize` lists, by patient, the results that a decision can still be recorded on. It is for clinicians only and opens with the same switch as the decision routes. No screen uses it yet: the Home section is a later pull request.

- **Listed:** a `shown` result of a report's current, completed evaluation, where the report is verified as the patient's for the file it holds now, no decision stands, and the cell it cites is not under dispute.
- **Counted, not listed:** results whose cited cell is under dispute, so that they do not vanish silently.
- **Merged patients** appear once, under the surviving record. Deleted patients do not appear.
- **Order:** the longest-waiting patient first, then the stored order of the medicines. Never by strength, gene or medicine.
- **Every medicine with a recommendation is listed**, not only the ones the patient takes. The founder approved this on 2026-12-22 for synthetic knowledge. Listing only active medications is needed before real guidelines are loaded, and needs its own approval (rule MD-6).
- **Shared rule:** the dispute condition is now one SQL fragment, read by this list and by the check made when a decision is saved.
- **Unchanged:** the migrations, the decision routes, the engine, the screens and staging.
- **Known gap:** the server still accepts a decision on a result that shows no recommendation, though spec 006 FR-006 allows only a `shown` one. This list follows the specification.
