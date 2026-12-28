# The hidden-tab results test waits for both reads

Date: 2026-12-22

One results-list test checks that a hidden tab does not re-read the list. It counted API calls as soon as the result text appeared, but the
decision history read can start just after that, so the `verify` check sometimes failed on an unrelated pull request.

The test now waits for both reads before it hides the tab, and still expects exactly two calls at the end. Only the test changes. The three
tests beside it that expect three calls did not fail in 1,500 repeats each, so they stay as they were.
