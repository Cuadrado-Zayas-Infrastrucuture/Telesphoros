# Test timeout: the no-raw-genomic-data migration spec
Date: 2026-12-02

`apps/backend/test/db/no-raw-genomic-data.pg-spec.ts` builds fresh databases and runs the migration chain on them, and its second test does so
twice. It ran on Jest's 5-second default, unlike the other migration specs, and timed out at 5 seconds in the merge-queue run for #556 (a docs-only
change), where it had passed in the three queue runs before. It now sets 60 seconds, as the neighbouring migration specs do. Test-only: no
assertion, migration or product code changes.
