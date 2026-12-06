# Clinical reviews can be signed with ML-DSA too: format 2 (post-quantum plan, slice B, part 2)
Date: 2026-12-06

Part 2 of slice B of [the post-quantum plan](../design/plans/post-quantum-readiness.md). The release's clinical review gains a format 2:
the reviewer signs the base and candidate commit ids plus a SHA-256 manifest of every file of the candidate (the commit ids are SHA-1),
with both his P-256 and his ML-DSA-65 KMS keys. The gate checks the ECDSA signature itself and asks KMS `Verify` about the ML-DSA one, so
the release script needs no new library. Format 2 becomes required by itself once the reviewer's ML-DSA key exists; until then format 1
still passes. [staging-release.md](../ops/staging-release.md) has the signing steps.

No KMS key, Terraform or staging change. Still to come: the ML-DSA KMS keys (part 3).
