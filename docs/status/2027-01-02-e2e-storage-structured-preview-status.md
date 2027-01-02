# e2e-storage structured-preview status locator fix
Date: 2027-01-02

Scoped the patient-link confirmation status assertion in `apps/frontend/storage-e2e/structured-preview.spec.ts` so it does not trip Playwright strict mode when `StructuredRevisionRecord` simultaneously renders its transient `Checking saved findings…` status while refreshing saved findings after verification.
