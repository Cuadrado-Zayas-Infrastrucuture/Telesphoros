# Visual patient history | review note

**Review scope** — The first V28 delivery is a display choice inside the existing History tab. Synthetic use only. The existing list is the default and remains available. There is no saved display preference or new browser storage.

## Reading the display

- Each column represents a local calendar day with a recorded event. Equal spacing does not mean equal elapsed time. Up to six dates appear together, earlier on the left. Use the arrows on smaller screens and longer records.
- Time filters cover 30, 90 or 365 local calendar days including the day of the read. **All loaded** uses the full set of events already assembled for the list. The list still expands in groups of 20. Neither view remedies an upstream first-page limit, failed read or the shared 50-detail-read limit.
- The dates come from the existing event builder. Medication records describe a recorded version. Decisions reflect intent. Documented and amended assessments appear in Outcomes. Scheduling and dismissal remain in Follow-ups. Open a marker to read the original wording, including the assessment date when supplied. Corrections and earlier versions stay distinct even when they share a day.
- Where several entries share a day and lane, the marker count opens every entry in that group. The original section links and result navigation remain available. The patient-added event has no link.
- Whole-report and individual-drug holds use the existing hold formatter. Holds from loaded current evaluations remain visible above the visual filter, even when their dates are outside the chosen period. This display cannot certify that all records were loaded or cleared.
- A reader-only account skips the follow-up request and its two lanes. The role check uses the existing follow-up read roles. Server authorization is unchanged. The timeline stays unavailable while identity is unknown.

No dose or exposure inference, comparison calculation, model call, new clinical action or recording path is introduced. New English labels are listed in [the patient language worksheet](../design/spanish/ls3-patient.md). Spanish remains pending founder wording and clinical review.

## Verification and review

- The component tests cover switching without another read, reader exclusion, clinician and reviewer access, same-day groups, period filtering, partial pages, holds and retry. Existing event and merged-record tests cover order, version history and source attribution.
- The Playwright cases use local sign-in with synthetic HTTP responses for the timeline. They exercise keyboard selection, source destinations, returning to List, tab state, reflow and axe at 375 and 1280 pixels in both color schemes. The separate unknown-identity cases use the in-memory service.
- Before clinical release, review labels and recording dates with clinicians, verify source history on the target environment and complete deployment and clinical sign-off. Local synthetic checks do not establish those approvals.
