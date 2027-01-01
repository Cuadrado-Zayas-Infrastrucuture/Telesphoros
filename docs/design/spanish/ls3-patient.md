# Spanish for the patient page (spec 050 LS3)

For the founders to fill in. Each row is one fixed string of a word table on the `patient` screen, with its key and its English exactly as the app
shows it. `{1}`, `{2}` and `{3}` are placeholders: the app puts a value there (a synthetic label, a date, an age, a count, a version, a drug name), and the
Spanish must keep each one. Write the Spanish in the last column. It is not machine translated (spec 050 R8).

- **Clinical and patient-safety tables** (`patient-identity`, `patient-demographics`, `patient-medications`, `patient-results`, `patient-timeline`, `patient-handover`): written by the
  founders and signed by two pharmacists with names and a date (spec 050 R7, LS-D4).
- **Interface tables** (`patient-page`, `patient-banner`): written by the founders and checked by one founder (LS-D4).
- **Accessible-name pairs (WCAG 2.5.3, R10):** in Spanish, `patient-identity.retryName` must start with `patient-identity.retry`, and
  `patient-medications.detailsFor`, `correctFor`, `stopFor`, and `earlierVersionsFor` must each start with their matching button text (`details`,
  `correct`, `stop`, `earlierVersions`).

`apps/frontend/src/lib/words/ls3List.test.ts` keeps this list in step with `SCREEN_TABLES.patient`: a string added, removed or changed in the code
without its row here fails the test. Subcomponents (`DemographicsForm`, `DemographicsValues`, `DemographicsVersions`, `MedicationForm`,
`MedicationValues`, `MedicationHistory`, `ResultsList`, `StoredResult`, `FollowupsSection`, and `GenomicProfileSection` in LS4) stay English until
their tables are extracted and signed; `TRANSLATED_SCREENS` does not add `patient` until LS3b.

## The `patient` screen

### `patient-identity` (clinical — two pharmacist signers required; see `docs/design/plans/patient-identity-spanish.md`)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-identity.unknown` | The patient's identity could not be loaded, so their name and date of birth are not shown. Make sure this is patient {1} before you act on anything below. |  |
| `patient-identity.retry` | Retry |  |
| `patient-identity.retryName` | Retry loading the identity |  |
| `patient-identity.section` | The demographics could not be loaded. Use Retry above. |  |
| `patient-identity.held` | Results, decisions and follow-ups open once the patient's identity has loaded. |  |

### `patient-page` (interface — one founder check)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-page.title` | Patient |  |
| `patient-page.titleWithLabel` | Patient {1} |  |
| `patient-page.loadFailed` | The patient could not be loaded. Please retry. |  |
| `patient-page.heading` | Patient |  |
| `patient-page.retry` | Retry |  |
| `patient-page.backToPatients` | Back to patients |  |
| `patient-page.backToHome` | Back to home |  |
| `patient-page.loading` | Loading patient record… |  |
| `patient-page.patientsBreadcrumb` | Patients |  |
| `patient-page.syntheticAdded` | Synthetic patient added {1} |  |
| `patient-page.syntheticBannerLead` | Synthetic data only. |  |
| `patient-page.syntheticBannerRest` | Clinical use not approved. |  |
| `patient-page.tabsLabel` | Patient record |  |
| `patient-page.tabMedications` | Medications |  |
| `patient-page.tabGenes` | Genes |  |
| `patient-page.tabLab` | Lab |  |
| `patient-page.tabHistory` | History |  |
| `patient-page.shortcuts` | Patient shortcuts |  |
| `patient-page.checkMedicine` | Check medicine |  |
| `patient-page.timeline` | Timeline |  |
| `patient-page.followups` | Follow-ups |  |
| `patient-page.results` | Results |  |
| `patient-page.demographics` | Demographics |  |
| `patient-page.exportMenu` | Export |  |
| `patient-page.manageMedications` | Manage medications |  |
| `patient-page.followupsOverdue` | {1} follow-ups are overdue. |  |
| `patient-page.followupsUnread` | The follow-ups could not be read. |  |
| `patient-page.openFollowups` | Open follow-ups |  |

### `patient-banner` (interface — one founder check)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-banner.groupLabel` | Patient identity |  |
| `patient-banner.dateOfBirth` | Date of birth |  |
| `patient-banner.age` | Age |  |
| `patient-banner.sex` | Sex |  |
| `patient-banner.years` | {1} years |  |
| `patient-banner.sexMale` | Male |  |
| `patient-banner.sexFemale` | Female |  |

### `patient-demographics` (clinical — two pharmacist signers required)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-demographics.heading` | Demographics |  |
| `patient-demographics.erased` | This patient's identity was erased. Its versions can no longer be read, and none can be added. |  |
| `patient-demographics.earlierVersion` | Showing version {1}, an earlier version. |  |
| `patient-demographics.showCurrent` | Show the current version |  |
| `patient-demographics.empty` | No demographics recorded yet. |  |
| `patient-demographics.correct` | Correct |  |
| `patient-demographics.record` | Record demographics |  |

### `patient-medications` (clinical — two pharmacist signers required)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-medications.heading` | Medications |  |
| `patient-medications.mergedHeading` | Medications from merged charts |  |
| `patient-medications.mergedFailed` | Could not verify medications from merged charts. |  |
| `patient-medications.mergedHint` | Read only. The medication check below excludes these entries. Open the original chart to review or change a medication. |  |
| `patient-medications.mergedOwner` | Open {1} |  |
| `patient-medications.mergedAll` | Show all {1} medications |  |
| `patient-medications.mergedLess` | Show fewer medications |  |
| `patient-medications.refresh` | Refresh medications |  |
| `patient-medications.disclaimer` | Recorded medications only. This list does not change reports or provide drug–gene guidance. |  |
| `patient-medications.counts` | {1} active · {2} stopped |  |
| `patient-medications.filterLabel` | Find recorded medication |  |
| `patient-medications.saved` | Medication saved. |  |
| `patient-medications.loadFailed` | Medications could not be loaded. |  |
| `patient-medications.reload` | Reload medications |  |
| `patient-medications.loading` | Loading medications… |  |
| `patient-medications.empty` | No medications recorded yet. |  |
| `patient-medications.noFilterMatch` | No recorded medications match this filter. |  |
| `patient-medications.listLabel` | Recorded medications |  |
| `patient-medications.details` | Details |  |
| `patient-medications.detailsFor` | Details for {1} |  |
| `patient-medications.currentVersion` | Version {1} (current) |  |
| `patient-medications.correct` | Correct |  |
| `patient-medications.correctFor` | Correct {1} |  |
| `patient-medications.stop` | Stop |  |
| `patient-medications.stopFor` | Stop {1} |  |
| `patient-medications.earlierVersions` | Earlier versions |  |
| `patient-medications.earlierVersionsFor` | Earlier versions of {1} |  |
| `patient-medications.add` | Add medication |  |
| `patient-medications.drugListUnavailable` | The verified drug list is unavailable. Medication changes are disabled. |  |

### `patient-results` (clinical — two pharmacist signers required)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-results.sectionLabel` | Recorded results |  |
| `patient-results.heading` | Results and decisions |  |
| `patient-results.followupWaiting` | Decision saved. Its follow-up step opens when the follow-up form that is open now is closed. Until then no reminder exists for it. |  |
| `patient-results.decisionFollowupSaved` | Decision saved. Follow-up saved. |  |
| `patient-results.decisionNoFollowup` | Decision saved. No follow-up was scheduled, so no reminder was created. |  |
| `patient-results.followupNotLinkable` | This result belongs to another record merged with this one. A follow-up cannot be linked to its decision here. Use “Schedule follow-up” below to schedule one without the link. |  |

### `patient-timeline` (clinical — two pharmacist signers required)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-timeline.heading` | Timeline |  |
| `patient-timeline.loading` | Loading timeline… |  |
| `patient-timeline.view` | Timeline view |  |
| `patient-timeline.list` | List |  |
| `patient-timeline.visual` | Visual |  |
| `patient-timeline.earlier` | Earlier dates |  |
| `patient-timeline.later` | Later dates |  |
| `patient-timeline.recorded` | Event dates |  |
| `patient-timeline.period` | Filter by recording date |  |
| `patient-timeline.month` | 30 days |  |
| `patient-timeline.quarter` | 90 days |  |
| `patient-timeline.year` | 1 year |  |
| `patient-timeline.loaded` | All loaded |  |
| `patient-timeline.noEvents` | No loaded events in this period. |  |
| `patient-timeline.spacing` | Dates are spaced by event, not elapsed time. |  |
| `patient-timeline.oneDay` | 1 recorded date |  |
| `patient-timeline.range` | {1}–{2} of {3} recorded dates |  |
| `patient-timeline.dateGroup` | {1} on {2} |  |
| `patient-timeline.events` | {1} events |  |
| `patient-timeline.medicationsLane` | Medications |  |
| `patient-timeline.pgxLane` | PGx reports |  |
| `patient-timeline.decisionsLane` | Decisions |  |
| `patient-timeline.followupsLane` | Follow-ups |  |
| `patient-timeline.outcomesLane` | Outcomes |  |
| `patient-timeline.patientLane` | Patient |  |
| `patient-timeline.added` | Added |  |
| `patient-timeline.stopped` | Stopped |  |
| `patient-timeline.corrected` | Edited |  |
| `patient-timeline.attached` | Report |  |
| `patient-timeline.verified` | Linked |  |
| `patient-timeline.evaluation` | Result |  |
| `patient-timeline.held` | Held |  |
| `patient-timeline.recordedHolds` | Holds on current results |  |
| `patient-timeline.withdrawn` | Withdrawn |  |
| `patient-timeline.assessment` | Recorded |  |
| `patient-timeline.scheduled` | Scheduled |  |
| `patient-timeline.dismissed` | Dismissed |  |
| `patient-timeline.demographics` | Details |  |
| `patient-timeline.updated` | Updated {1} |  |
| `patient-timeline.more` | More events |  |
| `patient-timeline.retry` | Retry timeline |  |
| `patient-timeline.patientAdded` | Patient added · {1} |  |
| `patient-timeline.reportAttached` | Report attached: {1} · {2} |  |
| `patient-timeline.reportLinkVerified` | Report confirmed as this patient's · {1} |  |
| `patient-timeline.evaluationRecorded` | Evaluation recorded · {1} · Knowledge set {2} · {3} |  |
| `patient-timeline.evaluationHeld` | Evaluation recorded · held · Knowledge set {1} · Held: {2} · {3} |  |
| `patient-timeline.decisionRecorded` | Decision recorded: {1} · {2} · {3} |  |
| `patient-timeline.decisionCorrected` | Decision corrected: {1} · {2} |  |
| `patient-timeline.decisionWithdrawn` | Entry withdrawn · {1} |  |
| `patient-timeline.followupDocumented` | Follow-up documented · Response: {1} · {2} · Recorded {3} |  |
| `patient-timeline.followupScheduled` | Follow-up scheduled · Next follow-up: {1} ({2}) · Recorded {3} |  |
| `patient-timeline.followupRescheduled` | Follow-up rescheduled · Next follow-up: {1} ({2}) · Recorded {3} |  |
| `patient-timeline.followupDismissed` | Follow-up dismissed · Recorded {1} |  |
| `patient-timeline.followupCorrected` | Follow-up corrected · Response: {1} · {2} · Recorded {3} |  |
| `patient-timeline.medicationAdded` | Medication added · {1} · {2} |  |
| `patient-timeline.medicationCorrected` | Medication corrected · {1} · {2} |  |
| `patient-timeline.medicationStopped` | Medication stopped · {1} · {2} |  |
| `patient-timeline.demographicsRecorded` | Demographics recorded · Version {1} · {2} |  |
| `patient-timeline.failed` | Timeline: {1} could not be loaded. |  |
| `patient-timeline.partial` | Timeline: only the first page of {1} is shown. |  |
| `patient-timeline.capped` | Timeline: {1} reads stopped at the limit, so some events are missing. |  |

### `patient-handover` (clinical — two pharmacist signers required)

| Key | English | Spanish |
| --- | --- | --- |
| `patient-handover.openButton` | Patient summary for handover |  |
| `patient-handover.closeButton` | Close patient summary for handover |  |
| `patient-handover.heading` | Patient summary for handover |  |
| `patient-handover.intro` | Deterministic summary built only from the current results, decisions and follow-ups recorded for this patient. Not approved for clinical use. |  |
| `patient-handover.copyButton` | Copy handover summary |  |
| `patient-handover.copied` | Copied |  |
| `patient-handover.copyFailed` | Copy failed |  |
| `patient-handover.copiedAnnouncement` | Patient summary for handover copied. |  |
| `patient-handover.copyFailedAnnouncement` | Could not copy patient summary for handover. |  |
| `patient-handover.loading` | Loading handover summary… |  |
| `patient-handover.failed` | Handover summary could not be loaded. |  |
| `patient-handover.retry` | Retry handover summary |  |
| `patient-handover.title` | Patient summary for handover — {1} |  |
| `patient-handover.banner` | Synthetic data only. Clinical use not approved. |  |
| `patient-handover.generated` | Generated {1} · Generated by {2} |  |
| `patient-handover.resultsHeading` | Current results |  |
| `patient-handover.noResults` | No current results recorded. |  |
| `patient-handover.moreResults` | More results exist — this summary covers the first page. |  |
| `patient-handover.source` | Source: {1} |  |
| `patient-handover.provenance` | Knowledge set {1} · Engine {2} · Report {3} |  |
| `patient-handover.decisionFailed` | Current decision could not be loaded. |  |
| `patient-handover.followupsHeading` | Follow-up outcomes |  |
| `patient-handover.noFollowups` | No follow-ups recorded yet. |  |
| `patient-handover.moreFollowups` | More follow-ups exist — this summary covers the first page. |  |
| `patient-handover.scheduledNoOutcome` | scheduled, no outcome documented |  |
| `patient-handover.assessed` | {1} · Response: {2} |  |
| `patient-handover.assessedNotAssessed` | {1} · Response not assessed |  |
| `patient-handover.nextFollowup` | Next follow-up: {1} ({2}) · Responsible clinician: {3} |  |
| `patient-handover.exclusions` | Earlier evaluations are not included. Held results show no guidance. The what-if sandbox is not saved and is not included. |  |
| `patient-handover.footer` | Not approved for clinical use. |  |
| `patient-handover.generatedAt` | Generated {1} |  |
