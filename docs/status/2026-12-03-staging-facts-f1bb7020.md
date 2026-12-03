# Staging facts after the 2026-12-03 release of f1bb7020
Date: 2026-12-03

The release of `main` `f1bb7020` (#559) migrated staging through 0080 and put the API on revision 26 and the worker on 21, on the hand-pushed
image `sha256:1500807100fb…`. The frontend was published from the same commit. `staging-expected.json` and `environments.md` now name them;
the break-glass log in `ci-cd.md` gains the image, the superseded `ed80eaa88982` exception is retired, and the release's clinical-review record
(21 files, under the staging exception) is copied to `docs/ops/clinical-reviews/`. Docs only.
