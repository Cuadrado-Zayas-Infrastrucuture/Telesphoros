# A clinician decision is accepted only on a result that shows a recommendation

Date: 2026-12-22

[Spec 006](../../specs/006-clinician-decision-records/spec.md) FR-006 allows a clinician decision only on a result whose outcome is `shown`. The server refused only `held`, so it also stored decisions on abstained, no-guideline and no-published-recommendation results. The patient page never offered one there; a direct API call could record it. This closes the known gap named in [the undecided-results entry](2026-12-22-undecided-results-read.md): the list and the save check now follow the same outcome rule. The founder approved closing the gap on 2026-12-22.

- **Now:** a new entry on any result that is not `shown` gets 409 `decision-basis-unavailable`, and nothing is stored.
- **Entries already stored on such results are frozen** (founder decision): they stay readable and a retry of the original request still returns them, but they cannot be amended, withdrawn or replaced. The same already happens after a retraction. Whether staging holds any was not checked.
- **New refusal message:** "A decision can be recorded only on a result that shows a recommendation, on a current evaluation whose evidence is not under dispute." The old one spoke of an "unheld" evaluation.
- **Also corrected:** [architecture.md](../architecture.md) said clinician decisions answer 503 under the synthetic assessment. They have been open there since 2026-12-06; acknowledgements, corrections and disputes do answer 503.
- **Unchanged:** acknowledgements, the patient page, migrations, stored rows and the policy name `cdr-eligibility-v1`, whose approved definition already said `shown`.
