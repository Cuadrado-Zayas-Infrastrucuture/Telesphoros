# Spanish for the review page (workflow item #4, spec 04)

For the founders to fill in. Each row is one fixed string of the `review` word table, with its key and its English exactly as the app
shows it. `{1}` and `{2}` are placeholders: the app puts a value there (a patient label, a date, a count, a file fingerprint), and the
Spanish must keep each one. Write the Spanish in the last column. It is not machine translated (spec 050 R8).

- **Clinical table** (`review`): written by the founders and signed by two pharmacists with names and a date (spec 050 R7, LS-D4).
- **Accessible-name pair (WCAG 2.5.3, R10):** in Spanish, `review.openFor` must start with `review.openReview`.

`apps/frontend/src/lib/words/ls3ReviewList.test.ts` keeps this list in step with `SCREEN_TABLES.review`: a string added, removed or changed in the code
without its row here fails the test. `TRANSLATED_SCREENS` does not add `review` until its Spanish is written and signed.

## The `review` screen

### `review` (clinical — two pharmacist signers required)

| Key | English | Spanish |
| --- | --- | --- |
| `review.title` | Review |  |
| `review.heading` | Review |  |
| `review.intro` | What is waiting for a reviewer, oldest first. A review records only what was checked. It never approves clinical use. |  |
| `review.capturesHeading` | Captures |  |
| `review.capturesOff` | Capture review is not available in this environment. |  |
| `review.capturesRejected` | A rejected capture leaves this queue and waits for a new upload. |  |
| `review.patientLinksHeading` | Patient links |  |
| `review.findingsHeading` | Findings |  |
| `review.quarantineHeading` | Quarantine |  |
| `review.loadingLinks` | Loading patient links… |  |
| `review.loadingFindings` | Loading findings… |  |
| `review.loadingQuarantine` | Loading quarantine… |  |
| `review.failedLinks` | Patient links could not be loaded. |  |
| `review.failedFindings` | Findings could not be loaded. |  |
| `review.failedQuarantine` | Quarantine could not be loaded. |  |
| `review.retryLinks` | Retry patient links |  |
| `review.retryFindings` | Retry findings |  |
| `review.retryQuarantine` | Retry quarantine |  |
| `review.offLinks` | Patient-link review is not available in this environment. |  |
| `review.offFindings` | Finding review is not available in this environment. |  |
| `review.offQuarantine` | Quarantine is not available in this environment. |  |
| `review.emptyLinks` | No patient links are waiting for review. |  |
| `review.emptyFindings` | No findings are waiting for review. |  |
| `review.emptyQuarantine` | No reports are quarantined. |  |
| `review.linksCount` | {1} waiting in all. |  |
| `review.findingsCount` | {1} waiting in all. |  |
| `review.quarantineCount` | {1} waiting in all. |  |
| `review.previous` | Previous |  |
| `review.moreLinks` | More patient links |  |
| `review.moreFindings` | More findings |  |
| `review.moreQuarantine` | More quarantined reports |  |
| `review.waitingForAnother` | Waiting for another reviewer |  |
| `review.cannotDecideOwn` | You registered or uploaded this report, so another reviewer must decide it. |  |
| `review.staleDecision` | An earlier decision was made for a previous file. |  |
| `review.uploaded` | Uploaded {1} |  |
| `review.openReview` | Open review |  |
| `review.openFor` | Open review for {1} |  |
| `review.openPatientFor` | Open patient {1} |  |
| `review.closeReview` | Close review |  |
| `review.linkUnverified` | Unverified |  |
| `review.linkVerified` | Verified |  |
| `review.linkRejected` | Rejected |  |
| `review.reviewAwaiting` | Awaiting review |  |
| `review.reviewInProgress` | Review in progress |  |
| `review.reviewAttention` | Review needs attention |  |
| `review.reviewComplete` | Findings review complete |  |
| `review.recordNotReviewable` | Not open for findings review |  |
| `review.findingsRemaining` | {1} of {2} findings still need review |  |
| `review.heldFindings` | {1} findings on hold |  |
| `review.previewLoading` | Reading the stored file… |  |
| `review.previewFailed` | The stored file could not be read. |  |
| `review.previewRetry` | Retry reading the file |  |
| `review.selectedPatient` | Selected patient |  |
| `review.patientReference` | Patient reference on file |  |
| `review.linkStateLabel` | Patient link |  |
| `review.fingerprint` | File fingerprint: {1} · version {2} |  |
| `review.decisionLabel` | Patient-link decision |  |
| `review.decisionVerified` | Confirm patient match |  |
| `review.decisionRejected` | Reject patient match |  |
| `review.reasonLabel` | Reason for decision |  |
| `review.reasonSelect` | Select a reason |  |
| `review.confirmLink` | I checked the file’s patient reference against the selected patient and confirm this decision. |  |
| `review.recordDecision` | Record patient-link decision |  |
| `review.recordingDecision` | Recording decision… |  |
| `review.decisionRecorded` | Patient-link decision recorded. |  |
| `review.decisionFailed` | The decision could not be recorded. The report may have changed; open it again before deciding. |  |
| `review.decidedOn` | Recorded {1} |  |
| `review.methodIdentifierMatch` | Identifier match |  |
| `review.methodPersonConfirmed` | Person confirmed |  |
| `review.basisNoIdentifier` | No identifier on report |  |
| `review.basisNotRegistered` | Identifier not registered |  |
| `review.basisDocumented` | Documented clinic procedure |  |
| `review.basisDifferentPerson` | Different person |  |
| `review.basisIdentifierConflict` | Identifier conflict |  |
| `review.basisCannotEstablish` | Cannot establish |  |
| `review.recordLoading` | Reading saved findings… |  |
| `review.recordFailed` | Saved findings could not be read. |  |
| `review.recordRetry` | Retry saved findings |  |
| `review.recordNotRecorded` | Findings are not saved for review yet. |  |
| `review.findingMatches` | Matches source |  |
| `review.findingDoesNotMatch` | Does not match |  |
| `review.findingHold` | Hold for clarification |  |
| `review.findingDecisionRecorded` | Finding review recorded. |  |
| `review.findingDecisionFailed` | The finding review could not be recorded. The evidence may have changed; reload before deciding again. |  |
| `review.findingNotReviewed` | Not reviewed |  |
| `review.findingAccepted` | Matches its source |  |
| `review.findingRejected` | Does not match its source |  |
| `review.findingHeld` | On hold · needs clarification |  |
| `review.reasonMatchesSource` | Matches source |  |
| `review.reasonDoesNotMatch` | Does not match source |  |
| `review.reasonSourceUnreadable` | Source unreadable |  |
| `review.reasonNeedsClarification` | Needs clarification |  |
| `review.reasonSourceUncertain` | Source uncertain |  |
| `review.findingDecidedAt` | Decided {1} |  |
| `review.rejectedBasis` | Rejected: {1} |  |
| `review.rejectedAt` | Rejected {1} |  |
| `review.activeEvaluations` | {1} evaluations still need retraction |  |
| `review.retractEvaluation` | Retract evaluation |  |
| `review.retractLoading` | Reading the evaluation… |  |
| `review.retractFailed` | The evaluation could not be read. |  |
| `review.retractConfirm` | Retract as wrong patient |  |
| `review.retracting` | Retracting… |  |
| `review.retracted` | Evaluation retracted as wrong patient. |  |
| `review.retractNotPossible` | This evaluation is already retracted or superseded. |  |
| `review.retractChanged` | This evaluation changed since it was loaded. Reload it and decide again. |  |
| `review.retractFailedSave` | The retraction could not be recorded. Reload the evaluation and try again. |  |
| `review.noCorrections` | No corrections yet. |  |
| `review.correctionsCount` | {1} corrections recorded |  |
| `review.retractIntro` | Retraction names the last correction you saw. A changed evaluation is refused until you reload it. |  |
| `review.receiptReadyNote` | Result received and ready for structured entry. |  |
| `review.receiptHeldNote` | Result received and held. |  |
| `review.receiptEntryNote` | A clinician still needs to record this result as structured data before its findings can be reviewed. |  |
| `review.received` | Received {1} |  |
