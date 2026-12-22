# A dispute stops decisions only on the results that cite the disputed guideline cell

Date: 2026-12-22

While any guideline cell was under dispute, the patient page refused a new decision on every result in the organization. The server, and [spec 006](../../specs/006-clinician-decision-records/spec.md) FR-006, refuse only the results that cite the disputed cell. The founder approved following the server on 2026-12-22.

- **Now:** the page uses the server's answer for each result (`basis` in its decision history). A disputed result still shows no decision form, and keeps the same sentence saying why. If that answer cannot be read, no form is shown.
- **Also corrected:** during a dispute, "Decisions needed" was empty and the patient's count of recorded decisions read 0.
- **New wording, for a pharmacist to approve:** above the results, "Active evidence dispute. New decisions are unavailable." became "Some guideline evidence is under dispute. A result that cites it says so when you open it, and cannot take a new decision."
- **Unchanged:** the API, the check made when a decision is saved, permissions and migrations.
