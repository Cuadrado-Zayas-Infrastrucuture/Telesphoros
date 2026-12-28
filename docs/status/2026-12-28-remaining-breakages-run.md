# Deliberate breakages: every entry a sealed job can run is now caught

Date: 2026-12-28

The 55 entries of `scripts/breakages/catalogue.json` that had no result and need no browser were run in sealed jobs, with the runner that says `caught`
only when the expected test itself failed. On `0cc6e155`, 2026-12-22, 54 were caught and none survived. N3-3 proved nothing: its replacement was invalid
code, so no test ran. The patient page change repaired it.

On 2026-12-28 the entries whose code, test or text had changed since were run again: 14 on `b6bee061`, and 7 and N3-3 on `9294c501`. All were caught. Of
the 90 entries now in [the catalogue](../verification/breakages.md), 88 are caught.

Open: the two browser entries (B2-10 and W2-5), which have never been run. No catalogue entry, test, product code, API, migration or Terraform change.
