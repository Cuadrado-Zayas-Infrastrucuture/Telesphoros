# Deliberate breakages: 14 stale entries repaired, one removed, and a check that finds the next one

Date: 2026-12-22

Fifteen of the 82 entries in `scripts/breakages/catalogue.json` no longer matched the code, so the breakages they describe could not run and proved
nothing. Fourteen are repaired; each was run in a sealed job and caught by the test it names. B2-7 is removed: the founder reversed its rule on
2026-12-13, when decisions were turned on in the synthetic staging. The catalogue now holds 81 entries.

`scripts/breakages/catalogue.test.mjs`, part of `pnpm test:scripts` and so of CI's `verify` job, now fails when an entry's text no longer occurs exactly
once in its file, or its test file is gone. On the catalogue as it was, it failed and named exactly those 15.

Five entries changed in meaning, not only in place (H2-5, H2-6, C1-2, C1-5 and N4-3); [the catalogue page](../verification/breakages.md) says how.
Open: the other 67 entries have still not been run. No product code, existing test, API, migration or Terraform change.
