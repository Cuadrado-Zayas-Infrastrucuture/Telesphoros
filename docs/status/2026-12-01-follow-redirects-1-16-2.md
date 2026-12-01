# follow-redirects 1.16.2
Date: 2026-12-01

The lockfile moves follow-redirects, which axios brings into `packages/smart-pilot`, from 1.16.1 to 1.16.2, the release that fixes advisory GHSA-mrwp-f3q8-3g9p. axios 1.20.0 already allows it (`^1.16.0`), so no manifest and no override changes: only the resolved version and its integrity hash.

Dependencies only; nothing is deployed.
