# Post-quantum readiness: inventory and plan (plan only)
Date: 2026-12-04

[docs/design/plans/post-quantum-readiness.md](../design/plans/post-quantum-readiness.md) lists every place the project relies on RSA, ECC or
Diffie-Hellman, MD5, SHA-1 and AES-128, read from `main` `e8dc715`.

**What it found.** No code encrypts with RSA or ECC: encryption at rest is AES-256 throughout. The exposure is the TLS key exchange on the
application's outbound connections, with KMS data-key responses first, and four signature schemes. The browser-facing load balancer already
offers hybrid ML-KEM.

**What it proposes.** Four slices, awaiting the founder's approval:
- **A:** a runtime that offers ML-KEM.
- **B:** ML-DSA for knowledge and clinical-review signatures.
- **C:** a SHA-256 checksum beside MD5 in off-site uploads.
- **D:** AES-256 only on the database link.

The staging-status table is still to be quoted before A or B. Docs only: no code, Terraform or staging change.
