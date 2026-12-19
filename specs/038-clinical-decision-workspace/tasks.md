# Tasks: Clinical decision workspace

Front end only. No API route, shared type, migration, clinical rule, role, release gate or deployment setting changes. The plan is the
decisions in [spec.md](spec.md). One branch and one pull request per slice.

## Slice 1: an honest surface (`feat/clinical-workspace-1-honest-surface`)

- [x] T101 (D2, F01) `WorkspaceConversation`: the patient choice starts empty; the details say which patient the report will be stored
  for, or that none is chosen.
- [x] T102 (D3, F02) `WorkspaceConversation`, `ConversationWelcome`: the box and the welcome say typed questions are not answered; the
  welcome lists what can be done, with the patient link only for roles that may read records.
- [x] T103 (D4, F03) `PatientResults`, `StoredResult`, `lib/clinicianDecisions.ts` (`decisionStanding`): results load with the page; a
  result a decision can be recorded on shows its decision controls; any other says why not and keeps its history behind a disclosure.
  `DecisionPanel` uses the same conditions it always applied, now from one function.
- [x] T104 (D5, F04) `lib/citationView.ts`, `ResultSource`, `ResultDetails`: the citation as labelled lines, "not recorded" for a part
  the stored citation lacks, an `https`-only source link, and the stored form under "Technical provenance".
- [x] T105 (D6, F05) `lib/resultStatus.ts`, `AssessmentResult`: "Assessment completed." in the ordinary colour.
- [x] T106 Tests. New: two similar patients and no automatic choice; an upload stays with the patient it was sent for; the welcome and
  placeholder; no success colour beside a restrictive recommendation; the citation lines, missing parts, cautions and link schemes;
  held, no-guideline and no-recommendation outcomes stay distinct and each says why no decision can be recorded. Changed, because they
  pinned the old behaviour: the upload tests now choose a patient; the result tests no longer click "Recorded results" or "Decision and
  history". No assertion was removed without a replacement.
- [x] T107 Controls, 2026-11-12, in the sealed sandbox. Each of these was applied alone and turned the named tests red, and the
  unmodified code passed: the first-patient fallback restored (2 tests); the completion line green again (2); the decision controls
  behind a click (2); the readable source removed (8); any link scheme accepted (2); the old placeholder (1).
- [x] T108 Results, 2026-11-12, in the sealed sandbox: see the status note `docs/status/2026-11-12-clinical-workspace-slice-1.md`.
- [ ] T109 Not done, and needed before a release: the Playwright suites (`decision-e2e`, `product-demo-e2e`, `e2e`, `storage-e2e`) were
  not run, because the sandbox has no browser; two of their specs were edited by reading. No rendered screen was inspected.
  The pull-request `browser` job runs `e2e`, `local-e2e` and `report-workspace` only: the two edited specs (`decision-e2e`,
  `product-demo-e2e`) are run by neither it nor the nightly job, so a person runs them.
  **Since 2026-12-19** every one of these suites has a workflow: `product-demo-e2e` in the pull-request `browser` check, `e2e:storage` and the
  patient decisions (`patient-decisions.spec.ts`, formerly `decision-e2e`) in the nightly `e2e-storage`. Still open: a person looking at the screens.
- [x] T110 Hosted run 1 of #384 failed in `browser`: the welcome's "Open a patient" link was 17 pixels tall, under the 44-pixel
  target (`e2e/foundation.spec.ts`). Fixed with the control-height utility; `WorkspacePage.test.tsx` now checks the link carries it.

## Slice 2: the patient decision workspace

- [x] T201 (D9) `ResultsList`, `StoredResult`: rows that always show drug, outcome and phenotype; one result open; the first current
  result (or the one `?result=` names) opens when a page is first read; a re-read does not move the selection.
- [x] T202 (D10, D11, D13) `lib/resultEvidence.ts`, `ResultEvidence`, `EvidenceBlock`: the four evidence parts as views of fields the
  result carries.
- [x] T203 (D12) `lib/patientLabel.ts`, `PatientPage`, `DecisionPanel`, `DecisionForm`: the decision form names its patient and drug.
- [x] T204 Tests. New: what an assessment used, lacked and whose gap that is; a gene with no state is not assumed; an unknown reason;
  "What changed?" only when there is something; twenty-two drugs with one result open and one decision history read; the current
  result opens before a withdrawn one listed above it; a named result opens; the form names its patient. Changed, because selection is
  new: the not-current and mixed-outcome tests open a row first.
- [x] T205 Controls, 2026-11-12, in the sealed sandbox. Each alone turned the named tests red: a report gap filed under guidelines (1);
  a gene with no usable result read as used (1); a gene with no state dropped (1); every result open at once (7); the first listed
  result opened even if withdrawn (5); a re-read moving the open result (3); the form naming no patient (1); changed guidelines not
  reported (1); the result's reason repeated beside the gene's (1).
- [ ] T206 Not done: no browser run; the two-column layout at 1024px and wider, the row buttons' focus ring and the widened page were
  not seen. D11's grouping awaits a pharmacist. No fixed identity bar (D12). `decision-e2e/patient-decisions.spec.ts` gained one step
  by reading (open the row that is not current); no pull-request or nightly job runs that suite, so a person runs it.
- [x] T207 Before the pull request, 2026-11-12: replayed on `main` as one commit after slice 1 merged (#384); the code the controls of
  T205 ran on is unchanged. On that commit, in sealed jobs: the verify tier, the backend memory, PostgreSQL, PostgreSQL and S3 tiers,
  the worker tier, and the secret scan. The slice's one new control, the result's row button, was read against the 44-pixel rule of
  T110 and carries the control height; that is a reading, not a measurement.

## Slice 3: decision and follow-up, comparison, scope, events

- [x] T301 (D14, D15) `DecisionForm`, `DecisionPanel`, `FollowupForm`, `FollowupsSection`, `PatientClinicalSections`,
  `lib/clinicianDecisions.ts` (`DecisionLink`): the optional second step, started from the history read; both outcomes reported; the
  step waits for an open follow-up form; the review-by and reminder-date wording.
- [x] T302 (D16) `SourceComparison`, `StructuredFindingsReview`: the conflicting sources side by side from the saved history.
- [x] T303 (D17) `PatientRoster`: the filter states how far it reaches.
- [x] T304 (D18) `StoredResult`, `ResultsList`, `RecommendationSummaryRegion`, `lib/resultRenders.ts`: render capture on the open
  current result; the queue stops when the route is switched off.
- [x] T305 Tests. `pages/PatientDecisionFollowup.test.tsx` runs the real patient page, forms and API clients against a stand-in for the
  HTTP boundary: one patient, a current recommendation, its evidence, a deferral with a review-by date, and its follow-up; a failed
  follow-up save retried alone as the same request; a cancel; no step without asking; a lost decision reply retried as the same request;
  a 409; a double click; a paused environment; a reviewer. It proves the browser's side only. Also: the render queue's switched-off rule
  with two controls; the source comparison; the filter's scope. Its stand-in adds `scrollIntoView`, which jsdom lacks.
- [x] T306 Controls, 2026-11-12, in the sealed sandbox. Each alone turned the named test red: the step started without being asked; a
  failed follow-up retried as a new request; a cancelled follow-up reported as saved; the step offered where recording is paused; a
  switched-off route asked again; display measured in the synthetic staging; the review-by date not offered to the follow-up; the
  comparison marking no upload; the filter claiming to search everything.
- [ ] T307 Not done: no browser run, so the comparison table's overflow on a narrow screen and the focus ring of the measured region
  were not seen. The step-2 flow was not run against a real API: `decision-e2e` covers the manual "Schedule linked follow-up" path and
  was not run either.
- [x] T308 Before the pull request, 2026-11-12: replayed on `main` as one commit after slice 2 merged (#385). On that commit, in sealed
  jobs, the verify tier, the backend memory and PostgreSQL tiers, the worker tier and the secret scan passed. PostgreSQL and S3: shards
  1 and 3 passed; in shard 2 one backend test this slice does not touch (`lab-reports-capture`, the race under load) fitted three of
  the four batches it requires, twice, and passed on its own with four. The status note has the detail. This slice adds no link or
  button; its new controls are the shared checkbox and input.

## Slice 4: home, accessibility, protocol

- [x] T401 (D19) `HomeFollowups`, `ConversationWelcome`, `WorkspaceConversation`: the follow-ups assigned to the person signed in, on
  the home, for the roles that read follow-ups. Results on hold are not listed (dependencies.md, entry 3).
- [x] T402 (D20) Tests: `pages/WorkspaceHome.test.tsx` (the list, the empty and failed states, the roles, an automated accessibility
  check); in `pages/PatientDecisionFollowup.test.tsx`, an automated accessibility check of the patient page with a result and the
  decision form open, and the result row from the keyboard.
- [x] T403 `docs/design/clinical-workspace-usability-protocol.md`: ten moderated tasks, what counts as a failure, the accessibility pass a
  person makes in a browser, and the wording a pharmacist approves.
- [x] T404 Controls, 2026-11-12, in the sealed sandbox: see the status note.
- [ ] T405 Not done: the protocol has not been run with anyone. No browser run of any slice.
- [x] T406 Before the pull request, 2026-11-12: replayed on `main` as one commit after slice 3 merged (#386). On that commit, in sealed
  jobs, the verify tier, the backend PostgreSQL tier, the PostgreSQL and S3 tier (all three shards) and the worker tier passed, and the
  secret scan found nothing. In the backend memory tier one test this slice does not touch (`test/db/readiness.pg-spec.ts`, "turns NOT
  ready when the database disappears") ran past its 5-second timeout while three jobs shared the machine, and passed on its own. The
  home list's link and retry button carry the control height. Read, not run: a hosted test records every request after the page is
  idle, and the list re-reads on window focus, as the sidebar's Follow-ups count already does on that page; the status note has the
  detail.

## The wording review (D21)

- [x] T501 (D8, D11, D21) The reviewed wording, 2026-11-14: `packages/cpic-schema/src/vocabulary.ts` (messages and reviewer actions),
  the evidence panel (`ResultEvidence`, `lib/resultEvidence.ts`), the decision and follow-up lines, the result's disclosures and source
  labels, the roster's search note, the chat's welcome and placeholder, and the home's follow-up list; the tests and the
  `decision-e2e` step that name them; `docs/design/outcomes-and-reason-codes.md` and the usability protocol. D11's grouping is
  confirmed unchanged.
