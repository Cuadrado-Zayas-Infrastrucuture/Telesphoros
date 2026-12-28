# A merged patient's results and decisions are shown

Date: 2026-12-28

After two patient records were merged, the patient page showed "The stored results did not match this patient." in place of the results of both. A merge rewrites no record, so the API answers with each result under the id of the record it was written for, and the page refused every id but its own. The founder approved the plan for this fix.

- **Results:** a result under another patient id is accepted only when both records, read from the API, lead to the same surviving patient. A different patient, a merge that was undone, or a record that cannot be read still shows no result at all. A patient without merged records costs no extra request.
- **Decisions:** the results list, "Decisions needed", the timeline, the handover summary and the medicine list read each decision history under the evaluation's own patient id. That check stays strict, and a saved decision carries the same id; the API refuses the surviving patient's.
- **Linked follow-ups:** the API links a follow-up only to a decision kept under the same record. Where that is not so, the page offers no linked follow-up and says why in one line.
- **Unchanged:** the API, the database, the API contract and staging.
- **Open:** the medication list and the follow-up list are still read for one record at a time, so what was written under the other record is not on the surviving patient's page.
