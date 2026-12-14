# DecisionPanel copy-button test flake fix

Date: 2026-12-13

## Summary

The "disables the copy button while the note is still loading, then enables it" test in `DecisionPanel.test.tsx` failed intermittently with `TypeError: resolveNote is not a function` (seen on PR #650 and PR #651 run 49152545204, passing on re-runs). The test captured the deferred note promise's resolver inside the `apiFetch` mock, but the loading UI renders from state as soon as the decision history loads, while the note fetch fires in a passive effect after that commit — so the test could observe the disabled button and the "Decision note is loading." line before the effect ran and the mock captured the resolver.

- **Fix (`apps/frontend/src/components/patients/DecisionPanel.test.tsx`):** the test now creates the deferred promise itself, before render, and hands it to `installApi`, whose pending-note branch returns that promise. The resolver therefore exists before any assertion, whether or not the note effect has fired; if it fires after the test resolves, it receives the already-resolved response. The whole file was swept for the same captured-resolver pattern — this was the only instance.
- No component behaviour or wording changed; test determinism only. CI is the verification (no local run).
