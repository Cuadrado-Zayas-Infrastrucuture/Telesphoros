# Implementation Plan: the clinician workspace

**Spec**: [spec.md](spec.md) | **Status**: Approved by the founder on 2026-12-21. S1 only; the plan stops for approval again after every pull request

## Technical context

Existing stack only: NestJS 12, PostgreSQL 16, React 19, Vite 8, Tailwind 4, Zod, Jest, Vitest, Playwright, axe. **No new dependency.**
Next migration at the time of writing: 0086. Check again when each slice starts.

## Constitution check

| Principle | How this plan meets it |
| --- | --- |
| Plan first | Stops for approval here, and again after every pull request |
| Synthetic only | Fixtures use synthetic patients and labels |
| Inbound content is untrusted | Request text is stored and shown as text; never parsed, never evaluated (CW-9) |
| Tests earn their keep | Each CW rule has a control that succeeds and a broken version that fails |
| New numbered migrations | S4 and S7 only, each with a down file |
| One pull request per slice | Seven slices, each a draft off fresh `main`, never stacked |

## Slices

| Slice | Delivers | Touches | Waits for |
| --- | --- | --- | --- |
| **S1** | Lab order list fixed; `/lab-orders` page | Backend read, frontend | Approval |
| **Step 1** | Simpler Home, side menu, search of every patient (spec 9.1) | Frontend only | Approved 2026-12-22 |
| **S2** | Patient tabs, medicine list and open medicine | Frontend only | CW-D1; approval after step 1 |
| **S3** | Decision beside the medicine | Frontend only | S2 |
| **S4** | Request records | Migration, ledger, API | CW-D4, CW-D5 |
| **S5** | Note to the prescriber, reply, filled-in decision, working view | Frontend | S3, S4; CW-D2, CW-D3; signed words |
| **S6** | Asking the lab; Home lines | Frontend | S2, S4; signed words |
| **S7** | Locations | Migration, API, frontend | S1 |

S1 stands alone and fixes a live defect, so it goes first. S4 and S7 can go in either order; whichever is second takes the next migration number.

## S1: lab orders

- `lab-orders.schemas.ts`: add the parameters; refuse `open` with `status`.
- `lab-orders.repository.ts`: update the SQL and the in-memory versions together. Do the grouping, counting and ordering in SQL, before `LIMIT`. Keep the tier hours in one place: pass `TAT_TIER_HOURS` as parameters.
- `lab-orders.service.ts`: return `meta` only for `open=true`.
- `lib/labOrders.ts`: a separate strict schema for the open list; leave `listLabOrders` as it is.
- `HomeLabOrders.tsx`: read `open=true&limit=5`, use `meta.total`, link to `/lab-orders`. Delete its own status calculation.
- `pages/LabOrdersPage.tsx`: list and detail, All and Ordered by you, paging, the four states (loading, empty, failed, switched off). Route guarded for clinician and reviewer. Detail opens the patient; the Lab tab does not exist yet, so link to `#patient-lab-orders-heading`.
- Side menu: add "Lab orders" for those roles.

## S2: patient page

- New `components/patients/PatientTabs.tsx`, `MedicineList.tsx`, `MedicineDetail.tsx`. Compose existing sections; do not fork them.
- `PatientPage.tsx` keeps the identity reads and their rules exactly. Only the layout below the header changes.
- One pure function maps hash and query to a tab, with a table-driven test over every link in the codebase. Find them with a search for `#patient-results`, `#followups`, `?result=`, `?followup=` and the heading ids, including `CommandBar`, `patientTimeline.ts` and the worklist components.
- `GenomicCheckRow` is split so its content can be shown without its card. Keep its tests passing.
- Mount a tab on first visit; keep it mounted with `hidden`.
- Remove `PatientStickyBar` and `PatientAtAGlance` in the last commit, after the link test passes.

## S3: decision beside the medicine

- Lift the follow-up hand-off out of `PatientClinicalSections` so a decision made in either place starts the same second step.
- Load the evaluation with `GET /evaluations/:id` only when the panel opens. If it is not current, show the existing refusal.
- `?result=` keeps opening the result in History.

## S4: request records

- Read 0055, 0067 and 0076 first; copy their order of operations for the ledger event type.
- Register the table everywhere the catalog tests look: `append-only-tables.ts` (`record`), `test/helpers/schema-acceptance.ts`, `tenant-binding.pg-spec.ts`, `tenant-capability.pg-spec.ts`, foreign-key index and ledger verifier specs. Let the failing tests guide the list.
- Add every new GET to `access-review/route-keys.ts`; the organization list has no patient in its path, so record it as `other`.
- Module: `apps/backend/src/care-requests/`. It imports nothing from evaluation or profile code, and they import nothing from it. Add a test for both directions.
- The ledger event carries ids, codes, the note hash and the actor. Never the text.
- The down migration refuses while rows exist, as the other record tables do.

## S5 and S6: request screens

- One `useCareRequests(patientId)` read shared by the medicine, the Lab tab and the row words.
- Call `navigator.clipboard.writeText` directly in the click handler, before any await, or browsers may refuse it.
- Keep one request id for one attempt, through every retry.
- S5 adds the working view: a preference key and its Settings control. Test that no request changes with it.
- New words go in one word table. English only. Update the `docs/design/spanish/ls3-patient.md` list, which a test compares; leave its Spanish column for the founders.
- Home: "Waiting for a reply", mine, due first, first five, then a total.

## S7: locations

- Migration for `locations` and `pgx_lab_orders.location_id`; admin routes beside `members`; a section in Settings.
- `GET /lab-orders` always returns orders with no location when a location is given, and counts them.

## How each slice is verified

1. Run tests only the way `docs/ops/agent-policy.md` allows: in the sealed sandbox. The browser tier and git stay where that policy puts them. If the sandbox is not available, stop and say so. Do not run on the host.
2. Frontend slices: typecheck, lint, tests, brand tests, build, `check:chunks`, then Playwright at 375 and 1280 px, light and dark, with axe.
3. S1, S4 and S7: all three backend tiers. A run without PostgreSQL proves nothing about SQL or RLS.
4. For each CW rule touched, break it, watch the test fail, restore it, and say so in the pull request.
5. Add one `docs/status/` fragment, and a record in `docs/verification/` naming what was not run.

## Risks

| Risk | Answer |
| --- | --- |
| Moving sections breaks deep links | The link-map test is written first |
| One open medicine hides a warning | CW-4 and A5 |
| Someone reads a filled-in decision as the prescriber's own | CW-6, CW-7, A13, A14 |
| Free text holds patient details | Redactable notes, a hint on the form, nothing in logs or the ledger |
| Migration order between S4 and S7 | Take the number when the slice starts, not now |
