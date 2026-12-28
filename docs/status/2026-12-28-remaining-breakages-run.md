# Deliberate breakages: the other 55 were run, and one needs a new breakage

Date: 2026-12-28

The 55 entries of `scripts/breakages/catalogue.json` that had no result and need no browser were run in sealed jobs, with the runner that says `caught`
only when the expected test itself failed. 54 were caught and none survived. They ran on `0cc6e155` on 2026-12-22; the 14 whose code, test or entry
changed after that ran again on `b6bee061` on 2026-12-28, and were caught again.

N3-3 (the coverage line under the medications heading is always shown) came back `red-elsewhere`: the code around its line changed on 2026-12-13, its
replacement no longer parses, and no test ran. It proves nothing until it has a new breakage; [the catalogue page](../verification/breakages.md) says why.

Open: N3-3, and the two browser entries (B2-10 and W2-5), which have never been run. No catalogue entry, test, product code, API, migration or Terraform
change.
