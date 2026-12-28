# A clinician decision is accepted only on a result that shows a recommendation

Date: 2026-12-22

[Spec 006](../../specs/006-clinician-decision-records/spec.md) FR-006 allows a clinician decision only on a result whose outcome is `shown`. The server refused only `held`, so it also stored decisions on abstained, no-guideline and no-published-recommendation results. The patient page never offered one there; a direct API call could record it. This closes the known gap named in [the undecided-results entry](2026-12-22-undecided-results-read.md): the list and the save check now follow the same outcome rule. The founder approved closing the gap on 2026-12-22.

- **Now:** a new decision or an amendment on any result that is not `shown` gets 409 `decision-basis-unavailable`, and nothing is stored.
- **Entries already stored on such results** stay readable, and their author may still withdraw one (`entered-in-error`), as spec 006 provides for a decision made on the wrong result. FR-006 now says so. The exception lifts only this new rule: a withdrawal stays refused on a held result, after a correction, or under a dispute. The patient page hides the buttons on these results, so a withdrawal is possible only through the API for now. Whether staging holds any such entry was not checked.
- **New refusal message:** "A decision can be recorded only on a result that shows a recommendation, on a current evaluation whose evidence is not under dispute." The old one spoke of an "unheld" evaluation.
- **Also corrected:** [architecture.md](../architecture.md) said clinician decisions answer 503 under the synthetic assessment. They have been open there since 2026-12-06; acknowledgements, corrections and disputes do answer 503.
- **Unchanged:** acknowledgements, the patient page, migrations, stored rows and the policy name `cdr-eligibility-v1`, whose approved definition already said `shown`.
