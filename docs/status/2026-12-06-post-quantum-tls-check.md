# Checks that the runtime offers post-quantum TLS key exchange (post-quantum plan, slice A, step 1)
Date: 2026-12-06

Step 1 of slice A of [the post-quantum plan](../design/plans/post-quantum-readiness.md). The plan asks whether Node 22.23.5 already
offers the hybrid key exchange `X25519MLKEM768` before choosing an upgrade (D1). Two checks now answer that on every CI run:
- A backend test: Node's default TLS client and the application's own KMS client must connect to a server that accepts only that group.
  A client limited to classical groups must be refused.
- A smoke check in the image rehearsal: the same handshakes on the Node the image ships.

No runtime, cipher, Terraform or staging change. The Lambdas and the AWS endpoints themselves remain to be checked.

Result: both checks passed on CI. Node 22.23.5 bundles OpenSSL 3.5.9 and offers `X25519MLKEM768` by default, so no runtime upgrade (D1)
is needed for this.
