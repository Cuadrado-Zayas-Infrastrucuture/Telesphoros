# The Worklist loading test no longer depends on timing

Date: 2026-12-19

One Worklist test checks that Held results shows its loading line while follow-ups are still loading. The test's held results answered at
once, so on a slow runner the line was already gone when the test looked, and the `verify` check failed on an unrelated pull request.

The held results now wait until the loading line has been checked. Only the test changes.
