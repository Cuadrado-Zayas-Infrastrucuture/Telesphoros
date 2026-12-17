# Validation note: which origins production may load

A guideline cell or gene map states which source its content came from. `dpwg` and `fda` are now values a file may state, so content from those sources is not recorded as `unknown`. Neither is approved for production.

- The knowledge loader, under the production rules, refuses every file with content of an origin outside its approved list (`cpic`, `pharmgkb`, `pharmvar`). One such cell refuses the whole file, and one refused file refuses the whole set.
- The list names what is allowed, so an origin added to the schema later is refused until someone approves it in a reviewed change.
- Valid signatures do not override the refusal: the tests use files signed by two configured signers.
- Origin changes no outcome, reason code, hold or wording, and no existing file's content hash.

All test content is synthetic. Nothing here approves any source for clinical use.
