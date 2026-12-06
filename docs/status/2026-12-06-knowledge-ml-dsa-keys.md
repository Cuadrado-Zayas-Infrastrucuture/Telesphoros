# ML-DSA-65 knowledge signing keys in Terraform, switched off (post-quantum plan, slice B, part 3)
Date: 2026-12-06

Part 3 of slice B of [the post-quantum plan](../design/plans/post-quantum-readiness.md). `knowledge-signing.tf` can now give each knowledge signer
an ML-DSA-65 KMS key beside the P-256 one, behind `knowledge_signer_ml_dsa`, which is off. With it on, the API's `KNOWLEDGE_SIGNER_KEYS` carries
both public keys per signer, and the release checks (`SIGNER-KEYS-ON`, `verify.sh`) accept and compare that form.

Merging changes nothing in staging, not even an output: `verify.sh` finds each ML-DSA key by its alias, as the clinical review does. Turning the switch on is founder-run and planned only with the
`staging-status.sh` table: [knowledge-signing.md](../ops/knowledge-signing.md#ml-dsa-65-keys-post-quantum).
