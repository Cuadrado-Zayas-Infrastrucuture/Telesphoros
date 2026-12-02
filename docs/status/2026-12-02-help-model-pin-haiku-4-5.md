# Help's model: pinned to Claude Haiku 4.5
Date: 2026-12-02

The account has not been granted the newest Haiku-class model (`AccessDeniedException` on every call, rechecked the same day), and Claude
Haiku 4.5 met the live run's thresholds (46 of 60 answerable runs released, no injection marker released) with the founder's review. The
founder pinned Haiku 4.5 (C4a2-D1 as revised): the committed FR-016 entry (`apps/ai-service/evals/help/profile-allowlist.json`) now names its
`us.*` profile, with the same three regions and answers; the runbook, the C4a2 plan and the thresholds record say so. No code change: the
adapter already accepts the dated id. The newest model's id stays listed in the pinned-id rule, so it can replace this one with a re-pin and
its own live run. Still dormant: no environment sets the switches, the articles are drafts, and the clinical hold is in place.
