# The brand rules no longer allow blur

Date: 2026-12-19

The founder allowed blur at scroll edges on 2026-10-27 (spec 005), through one component. That component was removed as unused on 2026-12-01,
but the brand gate kept an exception for its two files, so a file recreated under either name could have used blur unnoticed. The founder
chose to ban blur completely.

- The brand gate rejects blur in every file, and a test proves that the two old file names get no exception.
- The unused `--size-blur-edge` token and its pin are removed.
- The brand guide and both agent rule files say "no blur".

Nothing on screen changes: no code used blur or the token.
