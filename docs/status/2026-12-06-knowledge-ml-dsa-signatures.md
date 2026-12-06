# Knowledge files can be signed with ML-DSA-65 (post-quantum plan, slice B, part 1)
Date: 2026-12-06

Part 1 of slice B of [the post-quantum plan](../design/plans/post-quantum-readiness.md). Reviewed knowledge files may carry `ml-dsa-65`
signatures beside the ECDSA ones. A signer in `KNOWLEDGE_SIGNER_KEYS` can now hold a P-256 key, an ML-DSA-65 key or both; with both,
the loader counts that signer only when both signatures verify (D3). `knowledge:sign` signs with an `ML_DSA_65` KMS key when given one.
ML-DSA verification comes from `@noble/post-quantum` 0.7.1, a new pinned dependency of the backend (D2).

No KMS key, Terraform or staging change. Still to come: clinical-review format 2 (part 2) and the ML-DSA KMS keys (part 3).
