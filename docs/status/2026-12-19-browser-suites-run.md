# The patient-decisions browser suite runs every night

Date: 2026-12-19

- **The gap.** `apps/frontend/e2e/patient-decisions.spec.ts` (recording a decision, a stale save, a retracted result, a reviewer's read-only view, a failed read) ran only when a person set a switch by hand. No workflow did, and without the switch it was skipped in silence.
- **Now** `pnpm --filter @telesphoros/backend test:decision-browser` runs it, and the nightly `e2e-storage` workflow calls that command. A rule in `.github/ci/supply-chain.test.mjs` goes red if the step is dropped. Asked for without PostgreSQL, the suite refuses instead of skipping.
- **The accessibility check** (`axeViolations` in `apps/frontend/e2e/helpers.ts`) now waits for colour changes to finish, so a colour is not measured halfway. `helpers.spec.ts` shows that it reports pale text and waits for a change in progress. Two identical copies of the function were removed; the specs that differ keep their own.
