# Deliberate breakages: caught now means that the expected test failed

Date: 2026-12-22

`scripts/breakages/run.mjs` called a breakage `caught` when the command failed and the expected test's title appeared anywhere in its output. Every
entry runs one test file, and Jest, Vitest and Playwright's list reporter then print the titles of the tests that passed too, so another test's
failure counted as a catch. In a sealed job the old runner reported `caught` for two entries made to expect a test that passes; the new one reports
`red-elsewhere` for both.

`scripts/breakages/outcome.mjs` now wants the title on a line that marks a failed test, with colours stripped. Its test uses captured output of all
three runners and is part of `pnpm test:scripts`.

Thirteen entries from the four tiers a sealed job can run were run under the new rule, and all were caught: W1-5 too, which [the catalogue
page](../verification/breakages.md) had named as a likely survivor. Open: the entries with an empty outcome there have not been run. No catalogue
entry, product code, existing test, API, migration or Terraform change.
