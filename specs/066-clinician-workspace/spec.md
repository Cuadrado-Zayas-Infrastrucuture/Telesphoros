# Feature Specification: the clinician workspace (CW)

**Feature number**: 066. Each slice gets its own branch and draft pull request off fresh `main`.

**Created**: 2026-12-21

**Status**: **Approved by the founder on 2026-12-21**, with the answers in section 9. Built one slice at a time as [plan.md](plan.md) sets out; approval so far covers building S1 only.

**Read from**: `main` at `66dc1fd`. If `main` has moved, re-read the files named here before planning a slice.

**References**: specs [006](../006-clinician-decision-records/spec.md), [038](../038-clinical-decision-workspace/spec.md), [044](../044-genomic-profile-medication-check/spec.md), [045](../045-phenoconversion-notice/spec.md), [049](../049-worklist-home/spec.md), [050](../050-workspace-spanish/spec.md), [057](../057-pgx-lab-orders-ingestion/spec.md), [058](../058-lab-orders-ingestion-ui/spec.md)

## 1. Purpose

A pharmacist or prescriber with no PGx background opens a patient, sees one medicine at a time, acts on it, and moves to the next. Today the
patient page is one long page: the check, the decision form and the follow-up are in different places, and a note to a prescriber or a
question to the lab leaves no record.

This spec delivers:

1. A patient page with four tabs, and a medicine list beside one open medicine.
2. The decision, and the note to the prescriber, beside the medicine.
3. A record of what was asked of a prescriber or a lab, what they answered, and a reminder when they do not.
4. A page of active lab orders for the whole organization, with an optional location filter.

**Nothing here changes clinical logic.** The engine, knowledge sets, hold rules, decision vocabulary and signed decision wording stay as they are.

## 2. Not in this spec

Do not build these, or prepare hooks for them. Each needs its own approved spec.

| Left out | Why it waits |
| --- | --- |
| Messages delivered to a lab inside Telesphoros, and lab staff accounts | First data shared between two organizations. Needs a security review and an agreement with each lab. |
| Records shared between organizations (PRHIE, TEFCA, or between customers) | Today another tenant's record looks like one that does not exist (`docs/auth.md`). Needs legal review, patient opt-out and patient matching. |
| AI-drafted notes and "Explain with AI" | Spec 063 gates: executed BAA, evaluation suite, two pharmacist signatures. |
| Hiding patients or orders by location | Patient access is organization-wide by design (spec 046). Location is a filter, never a permission. |
| A separate pharmacist or prescriber role | Both are `clinician`. See CW-10. |

## 3. What exists today

| Need | Already in the code | Gap |
| --- | --- | --- |
| Medication check | `GenomicProfileSection`, `GenomicProfileBody`, `GenomicCheckRow` | Every medicine is open at once |
| Record a decision | `DecisionPanel`, `DecisionForm`, inside `StoredResult` | `GenomicDecisionControl` sends the person down the page to it |
| Follow-up after a decision | `PatientClinicalSections` (spec 038 D14) | None. Keep it a separate save |
| Copy the evidence | `formatCheckBasis` in `lib/pgxBasisText.ts` | No record that anyone was told |
| Lab orders for the organization | `GET /lab-orders`, roles `clinician` and `reviewer` | See the defect below |
| Home | `WorklistPage` with `HomeFollowups`, `HomeHeldResults`, `HomeKnowledgeUpdates`, `HomeLabOrders` | No line for an unanswered question |

**Defect to fix first.** `HomeLabOrders` calls `listLabOrdersQueue(apiFetch, 25)`. The API returns the 25 newest orders of any status
(`ORDER BY created_at DESC LIMIT`), and the page then keeps the open ones and sorts them by lateness. Once 25 newer orders exist, an older
late order is not shown and not counted. "No open lab orders awaiting results." can be false.

## 4. Safety rules

These hold in every slice. Each needs a test that fails when the rule is broken.

| # | Rule |
| --- | --- |
| CW-1 | Synthetic data only. The existing synthetic banner stays on the patient page, above anything that can be acted on. |
| CW-2 | No outcome looks safer than it is. A medicine with no guideline is listed and named, with `NOT_SAFE_SENTENCE` ("This does not mean it is safe.") and `NO_GUIDANCE_MARKER`. Outside that one sentence, no new text says "safe", "no interaction", "not affected", "all clear" or "OK" about a medicine. |
| CW-3 | Nobody clears a hold by hand. No answer, note or button in this spec changes an outcome. A hold ends only through a new report, its reviews and a new evaluation. |
| CW-4 | Nothing important hides behind a click. Without opening a medicine, the list shows its outcome group and, in words, whether another medication can change it, whether reports conflict and whether guidelines changed. |
| CW-5 | Guideline text is quoted exactly, with its strength and source, and is never editable. |
| CW-6 | A decision belongs to the signed-in person. A prescriber's reply is recorded as a reply, never as that prescriber's decision. |
| CW-7 | Nothing saves without a press. A reply may fill in the decision form; the person still confirms it. |
| CW-8 | The app never says a message was sent. It says the text was copied, because it cannot see delivery. |
| CW-9 | A gene result written in an answer is only text. No code path reads request text into an evaluation, a gene state or a report. |
| CW-10 | The pharmacist or prescriber view changes which button comes first. It never grants, removes or checks a permission. |
| CW-11 | While the patient's identity could not be read (`RecordingHeldContext`), nothing that records something is offered. |
| CW-12 | Every record is tenant-scoped with forced RLS, append-only, and has its ledger event. Another tenant's id answers 404. |
| CW-13 | No patient name, birth date, note text or medicine appears in a URL, a log or an error message. |

## 5. The patient page

### 5.1 Header and tabs

The header keeps the synthetic banner, breadcrumb, label, `PatientBanner` and the identity warning. Handover, SBAR and the wallet card move
into one "Export" menu. Four tabs follow. `PatientStickyBar` and `PatientAtAGlance` are removed only when every link they hold works through a tab.

| Tab | Holds | Roles |
| --- | --- | --- |
| **Medications** (first) | Drug check, medicine list, open medicine, `MedicationsSection` under "Manage medications", class comparison and what-if as disclosures | clinical read roles |
| **Genes** | `GenomicGeneCards`, `GenomicGeneCoverageView` | clinical read roles |
| **Lab** | `PatientLabOrdersSection`; lab questions from slice S6 | clinician. Reviewer from S6, without order creation or ingestion |
| **History** | `PatientTimeline`, `PatientResults`, `FollowupsSection`, `DemographicsSection` | as each section today |

- **No function is lost.** The pull request lists every section and action on today's page and where it is now.
- The tab is in the address as `?tab=medications|genes|lab|history`. An unknown value, or a tab the person may not see, opens Medications.
- **Old links keep working.** Each opens its tab, then its section:

  | Link | Tab |
  | --- | --- |
  | `#genomic-profile-heading`, `#genomic-check-heading`, `#medications-heading` | Medications |
  | `#patient-lab-orders-heading` | Lab |
  | `#patient-results`, `?result=`, `#followups`, `?followup=`, `#demographics-heading` | History |

- Changing tab never loses an unsaved form: a visited tab stays mounted and hidden.
- One section failing to load never blanks another (spec 049 WL-1, WL-2).
- Tabs follow the ARIA pattern already in `GenomicProfileBody`: arrow keys, Home, End, one tab stop.

### 5.2 The medicine list

Four groups, in this order. An empty group is not shown.

| Group heading | `check.word` |
| --- | --- |
| Recommendation | `review` |
| On hold: needs review | `held` |
| The guideline gives no recommendation for this case | `no-recommendation` |
| No guideline for N drugs | `no-guideline-loaded` |

- Within a group, medicines keep the server's order. Nothing is ranked by urgency.
- The last group may be collapsed. Its count and `NOT_SAFE_SENTENCE` are always visible.
- A row shows the medicine, then one line of words for each that applies: "A medication can change this", "Reports disagree", "Guidelines changed", "Waiting for a reply", "Decision recorded".
- "Decision recorded" appears only when the history was read. If the read fails, the row says nothing about decisions, as `DecisionsNeeded` already does.
- Coverage, capped and awaiting-link-review sentences stay above the list, unchanged.

### 5.3 The open medicine

In this order: name and dose; outcome and strength; the quoted recommendation; "Because GENE is PHENOTYPE in this patient's report."; notices;
actions; evidence as a disclosure. It reuses `GenomicCheckLayerOne`, `GenomicContextNotices`, `GenomicCandidateNotices`, `GenomicResultLayers`
and `KnowledgeDiffPanel`. It does not restate their logic.

- First load opens the first medicine in the first group that is not empty.
- The open medicine is kept in page state, not in the address (CW-13).
- If one medicine has several shown results, the person chooses the result before deciding. None is chosen for them.
- Below 1024 px, the list and the medicine are separate views, with "All medications" to go back. Focus moves to the medicine's heading, and back to its row.

### 5.4 As built (S2, 2026-12-22)

The founder approved the plan for this slice on 2026-12-22, with the second row below. The other rows are choices made while building, for the founder to confirm in the pull request.

| Where | Difference | Why |
| --- | --- | --- |
| 5.2 | A fifth group, "Could not be evaluated", before "No guideline for N drugs" | The server's `no-recommendation` also covers an abstained result. "The guideline gives no recommendation" would be untrue for it |
| 5.2 | "Results for drugs not on the medication list" ends the list, with reports held as a whole | A recommendation or a hold for a drug nobody recorded was visible only in the stored results |
| 5.1 | The Genes tab shows `GenomicGeneCoverageView` only; `GenomicGeneCards` is removed | Everything on a gene card is on the coverage card. Both would list every gene twice |
| 5.1 | The drug check comes after the list, not before it | The list is what the person came for |
| 5.1 | An overdue follow-up, or follow-ups that could not be read, show above the tabs | They would otherwise wait unseen in History |
| 5.1 | "Manage medications" opens by itself when no medicine is recorded or the profile cannot be read | There is no list to read, and what is recorded must stay in reach |
| 5.1 | A `?result=` link finds its result on any page, or says that it is not there | It opened the first result of page 1: another drug's result |
| 5.1 | Signing in returns to the section a link named, not only to its page | A follow-up link would have opened Medications after sign-in |

## 6. Deciding and telling the prescriber

### 6.1 Buttons

| Working view | Main button | Also offered |
| --- | --- | --- |
| Pharmacist | Write to prescriber | Decide without writing |
| Prescriber, or not chosen | Record a decision | Write to prescriber |

Until S5 there is no note to write, so everyone sees "Record a decision". S5 adds the view. It is chosen in Settings, "I mostly work as", and kept with `preferenceStorage` (a new entry in `PREFERENCE_KEYS`). Only a `clinician` sees
these buttons. A held medicine, or one with no recommendation, has no decision button.

### 6.2 Decision beside the medicine

- `DecisionPanel` opens under the medicine, using the same API and signed words. Load its evaluation with the existing `GET /evaluations/:id`.
- `PatientResults` still shows the same history. There is one decision API and one form component.
- The follow-up stays a second, separate save (spec 038 D14).
- After saving, the main button is "Next: MEDICINE", the next `review` medicine with no decision, or "Back to worklist" when none is left. Nothing moves without a press.

### 6.3 Note to the prescriber

1. The person types who it is for (optional) and what they recommend. Medication records hold no prescriber, so nothing is filled in.
2. A fixed block shows what is added, from `formatCheckBasis`: genes, exact quote, strength, source, notices, "not approved". It cannot be edited.
3. A reminder date is filled in, two days ahead, and can be changed.
4. **Copy for the EHR** copies first, then records. The page then says "Note copied. Paste it into the EHR to deliver it."
5. If copying fails, nothing is recorded and the text stays. If recording fails after copying, the page says "Copied, but not recorded." with Retry. Retry reuses the same request id.

### 6.4 The reply

The person records what the prescriber said, how and when. The form then fills in the decision:

| Reply | Fills in | Detail needed |
| --- | --- | --- |
| Accepted | `accepted`, only if the person added no recommendation of their own. Otherwise nothing. | no |
| Changed | `modified` | yes |
| Declined | `rejected` | yes |
| Asked a question | nothing; the request stays open | yes |

`accepted` is signed as "Following the CPIC recommendation as written." A prescriber can accept a pharmacist's own advice that differs from
CPIC, so that case is never filled in. Reason and change codes are never filled in; the existing rules still require them. The page says "We
filled this in from the reply. Check that it is your decision." Cancel returns to the reply and keeps it.

## 7. Asking the lab

- "Ask the lab" is on a held medicine, in the Lab tab, and on a held result's row for a reviewer. Clinicians and reviewers can use it.
- If the same question is already open, the button opens that conversation instead (section 8.2).
- The message starts from fixed wording, chosen by topic. **This wording is a draft until one founder signs it (CW-D8).**

  | Topic | Starts from |
  | --- | --- |
  | `missing-result` | "The report has no result for GENE. Please send the GENE result in a report, or tell us why it was not reported." |
  | `clarify-result` | "Please clarify this result in the report: " |
  | `corrected-report` | "Please send a corrected report. What needs correcting: " |
  | `report-timing` | "Please tell us when the report will be ready." |
  | `other` | empty |

- An unfinished starter ("… correcting: ") cannot be copied until something is added.
- Added when copied: the order number and the report reference. Not added: patient label, name, birth date, medicines.
- The page says "Leave out names, medicines and anything else the lab does not need."
- Copy, record and failure behave as in 6.3. The answer form says "Do not type a gene result here. A result counts only when it arrives in a report."

  | Answer | What the page says next |
  | --- | --- |
  | A new or corrected report is coming (date needed) | Upload the report when it arrives. |
  | They answered the question | nothing more |
  | They need a new sample | Ask the prescriber to arrange a new sample. |
  | They cannot provide it | Tell the prescriber that no guidance is available. |

- For a held medicine the page always adds: "MEDICINE stays on hold until a new report is reviewed and evaluated."

## 8. Data and API

### 8.1 Lab orders (S1, S7)

`GET /lab-orders` gains optional parameters. A call without them answers exactly as today, because the browser's schema is strict.

| Parameter | Meaning |
| --- | --- |
| `open=true` | Status `draft`, `submitted`, `specimen-received`, `in-progress` or `failed`. With `status`: 400. |
| `mine=true` | `created_by` is the caller |
| `offset` | Paging, with the existing `limit` |
| `locationId` (S7) | One or more ids, or `none` |

With `open=true` the answer adds `meta: { total, limit, offset, counts: { attention, lateOrAtRisk, onTrack, notSubmitted } }`, counted by the
server over all matches, not the page. Groups, in order:

| Group | Orders |
| --- | --- |
| Needs attention | `failed` |
| Late or at risk | submitted or later, `slaStatus` `breached` or `at-risk` |
| On track | the rest of those submitted or later |
| Not submitted | `draft`; no time is shown |

Within a group, the earliest deadline comes first: `submitted_at` (or `created_at`) plus the tier's hours, then `id`. The SQL grouping and
`toLabOrderDto` must agree at 74.9%, 75%, 99.9% and 100% of the target. The target is the order's own (24, 48 or 120 hours).

### 8.2 Requests (S4)

One append-only table, `care_requests`, holds both conversations. One row is one entry; a conversation is a `thread_id`. Follow
`patient_followups` (0067) and `clinician_result_decisions` (0055): forced RLS, bound actor, current-membership check, advisory lock per
thread, request id and hash, ledger event, text in `event_notes`.

| Column | Notes |
| --- | --- |
| `id`, `seq`, `tenant_id`, `created_by`, `created_at`, `ledger_event_id` | As other `record` tables |
| `patient_id`, `thread_id`, `version` | `version` starts at 1; unique per thread |
| `entry_kind` | `asked`, `answered`, `closed`, `entered-in-error` |
| `audience` | `prescriber`, `lab` |
| `topic` | `recommendation` for a prescriber; section 7's topics for a lab |
| `result_id`, `evaluation_id` | Required for a prescriber; optional for a lab |
| `order_id`, `report_id`, `gene` | Lab only. `gene` required for `missing-result`; an order or a report always required |
| `answer_kind` | Prescriber: `accepted`, `changed`, `declined`, `question`. Lab: `report-coming`, `answered`, `new-sample`, `cannot-provide` |
| `answer_channel`, `answered_on` | `ehr-message`, `phone`, `fax`, `in-person`, `lab-portal`, `secure-email` |
| `due_date`, `due_timezone` | The reminder; for `report-coming`, the expected date |
| `note_id` | The person's own words, up to 1,000 characters. The added block is not stored; it is rebuilt from the linked result |
| `recipient_note_id` | Who it was for, if typed. Free text, so it is redactable too |
| `own_words` | Boolean: the person added a recommendation. Drives 6.4 |
| `creation_request_id`, `creation_request_hash` | A repeat returns the first record; a changed body with the same id is 409 |

The context columns (patient, audience, topic, result, evaluation, order, report, gene) cannot change within a thread. Every reference must
belong to the same tenant and patient.

**State** is computed, never stored:

| Latest entry | State |
| --- | --- |
| `asked`, or `answered` with `question` | waiting |
| `answered` with `report-coming` | waiting for a report |
| any other `answered`, or `closed` | closed |
| `entered-in-error` | withdrawn: shown in history, not counted |

A waiting thread is due when its date has passed in its own timezone, using `patient_followups_due_state`. "Ask again" adds an `asked` entry to
the same thread. A second open `missing-result` thread for the same patient, gene, and order or report is refused with 409 and the open `threadId`.

| Route | Roles |
| --- | --- |
| `GET /patients/:id/care-requests` | clinician, reviewer |
| `POST /patients/:id/care-requests` | clinician; reviewer for `audience: lab` only |
| `POST /patients/:id/care-requests/:threadId/entries` | same; carries the version it follows, 409 if stale |
| `GET /care-requests?state=open&assignment=mine` | clinician, reviewer. `mine` is who asked first. Returns `meta.total` and `counts.due` |

`reader` and `admin` get 403. Note text is read through the pattern decision notes already use, so redaction works.

### 8.3 Locations (S7)

- `locations`: `id`, `tenant_id`, `name`, `active`. An `admin` adds, renames and retires. Never deleted.
- `pgx_lab_orders.location_id`: nullable, same tenant. Required for a new order once the organization has an active location.
- A clinician can set the location of an open order that has none.
- "My locations" is a browser preference, not a permission. With none chosen, the page shows all.
- Orders with no location are always listed, under every choice of the filter, marked "No location". They never disappear.

## 9. Decisions only the founder can make

Answered by the founder on 2026-12-21, one at a time.

| # | Question | Recommendation | Answer |
| --- | --- | --- | --- |
| CW-D1 | Show one medicine in full and the rest as rows? This amends spec 044, where layer 1 is always open. | Yes, with CW-4 | **Yes**, one open |
| CW-D2 | Choose the main button from a browser preference, not a new role? | Yes | **Yes**, a browser preference |
| CW-D3 | Fill in the decision from the reply, as in 6.4? | Yes | **Yes** |
| CW-D4 | Store the note and message text, redactable, in `event_notes`? Without it there is no record of what was said. | Yes | **Yes**, stored and redactable |
| CW-D5 | Let reviewers read lab orders and ask the lab? This amends spec 058 rule 2.1. The API already lets them read orders. | Yes | **Yes**, both. S1 opens `/lab-orders` to reviewers; asking the lab comes in S6 |
| CW-D6 | Shorten the side menu to Home, Patients, Lab orders, Reports and Help, plus Review, Usage and Operations by role? "Attach a report" stays on Home; Follow-ups opens from Home. | Yes, in S3 | **Yes, in S3**. Changed on 2026-12-22: built before S2, with the simpler Home (section 9.1) |
| CW-D7 | Run the first four clinician sessions before S2? | Yes. S1 does not wait | **Yes**, before S2. Changed on 2026-12-22: they run after the redesign (section 9.1) |
| CW-D8 | Who signs the wording in 6.3, 6.4 and 7? | Both founders, before S5 and S6 merge | **One founder**, before S5 and S6 merge. Record the name and date with the signature |

### 9.1 Changed on 2026-12-22

The founder used the running app and found it overwhelming, with no clear place to start, and asked for a simple, guided one that works for a
pharmacist or physician in a hurry. The founder approved three steps, each its own pull request, stopping for approval after each:

1. Home, the side menu (CW-D6) and a patient search that always covers everyone.
2. The patient page: tabs and the medicine list (S2).
3. The decision beside the medicine (the rest of S3).

The four clinician sessions of CW-D7 move to after step 3, so they test the new screens and not the ones being replaced. Only step 1 is
approved to build.

Step 1 changes the screens only: no clinical logic, permission, API or signed wording. Its rules:

- Home reads top to bottom: find a patient, then what needs a person, each line one link that says who and what to do. A section with nothing
  to act on takes one quiet line.
- A whole patient code and Enter opens that patient. Part of a code never opens anything, even with one match.
- What left the side menu stays reachable: Attach a report from Home and Reports, follow-ups from Home, recent reports on Reports (newest
  first), Quick jump from the account menu and by its keys.
- Home has no list of results that still need a decision, because no read defines one. Home says so. That list needs its own slice.

## 10. Acceptance

| # | Scenario | Slice |
| --- | --- | --- |
| A1 | Given a late open order and 30 newer resulted orders, Home shows the late order and the right total. This test fails on today's code. | S1 |
| A2 | Given an order at each group boundary, the API's group and `slaStatus` agree. | S1 |
| A3 | Given another tenant's orders, none are listed or counted. | S1 |
| A4 | Given each old link in 5.1, the right tab opens and focus lands on the section. | S2 |
| A5 | Given a held medicine, a noticed medicine and one with no guideline, the list says so for each before anything is opened. | S2 |
| A6 | Given an unsaved form, changing tab and returning keeps it. | S2 |
| A7 | Given 20 medicines at 375 px and 1280 px, light and dark, the page is usable by keyboard with no axe WCAG A/AA violation and no sideways scroll. | S2 |
| A8 | Given a decision saved beside the medicine, `PatientResults` shows the same entry, and no follow-up exists unless it was saved separately. | S3 |
| A9 | Given either working view, the API's permissions are identical. | S5 |
| A10 | Given two people adding an entry to one thread at once, one succeeds and one gets 409. | S4 |
| A11 | Given an answer containing "GENEB Poor Metabolizer", the patient's genomic profile is byte-for-byte unchanged. | S4 |
| A12 | Given the clipboard refuses, nothing is recorded and the text is kept. | S5 |
| A13 | Given a note with the person's own advice and the reply "Accepted", no decision is filled in. | S5 |
| A14 | Given a reply that fills in a decision, nothing is stored until Confirm, and missing codes still refuse it. | S5 |
| A15 | Given "A new or corrected report is coming", the medicine is still held, and the request returns to Home after its date. | S6 |
| A16 | Given an open `missing-result` thread, "Ask the lab" opens it, from the medicine, the Lab tab and the held-results page. | S6 |
| A17 | Given a location filter, orders with no location are still listed. | S7 |

## 11. Where the mockup and this spec differ

The mockup is "Version 4" on the design canvas. **This spec wins.**

| Mockup | Build |
| --- | --- |
| 72-hour target | The order's own 24, 48 or 120 hours |
| "To Prescriber A, who ordered it" | A typed, optional recipient |
| The quote sits inside the editable note, with a check for changes | The quote is a separate fixed block |
| "Draft with AI", "Explain with AI", AI footer | Not built. The footer says "For clinicians only, not for patients." Add "AI can make mistakes." wherever AI text is shown |
| "Send to the lab", lab staff screens, Shared records tab | Not built (section 2). The lab message is copied |
| GENEA, GENEB, GENEC | Placeholders. Never pair a real drug with a real gene in fixtures unless it comes from the approved synthetic set |
