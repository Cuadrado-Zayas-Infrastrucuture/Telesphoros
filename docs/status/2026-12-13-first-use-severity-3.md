# Clinician first-use review — severity-3 fixes (F17–F21, F24, F25)

Date: 2026-12-13

## Summary

The first-use journey review's severity-3 findings are small copy and UX leaks: labels that use product jargon, a simulation that does not say so, and a free-text timezone. This slice fixes all seven. No clinical logic changed and no clinical wording changed; the copied evidence text itself is untouched.

- **F17, "Copy verified PGx basis":** the button on the medication row and the class peer row now reads "Copy the evidence for this drug", naming the content instead of the jargon. The copied/skipped status lines match ("Evidence for this drug copied.").
- **F18, "Try stopping this":** the row button now reads "Simulate stopping this", matching the sandbox's own verbs, so a first-timer knows the click opens a simulation.
- **F19, "Technical details":** the result disclosure is now labelled "Technical details (audit provenance)", saying who the raw codes and citation JSON are for. Nothing was removed; it is the traceability the product promises.
- **F20, "Refresh the decision history":** the follow-up checklist now says "Reopen this decision and try scheduling the follow-up again." in the clinician's terms.
- **F21, "Reminder timezone":** the free-text input is now a picker over the IANA timezone list (`Intl.supportedValuesOf('timeZone')`), still defaulted to the browser timezone, so a typo can no longer schedule a reminder in the wrong zone. A stored zone outside the list stays selectable as its own option.
- **F24, held results off state:** the worklist section and the held-results queue now say "Held results cannot be shown in this environment. This does not mean no results are held.", distinguishing "cannot be shown here" from "none".
- **F25, sandbox tab:** the tab reads "What-if sandbox (simulation)", so the one simulated view is distinguishable from the three views of the patient's actual record.
