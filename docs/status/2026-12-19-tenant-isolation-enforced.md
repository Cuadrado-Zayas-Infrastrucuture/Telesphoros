# The database now requires proof of the organization

Date: 2026-12-19

Until now, anything able to run SQL as the application's own login could read another organization's records by naming that organization in a session setting. From migration 0085 the database ignores that setting. It answers only for a short-lived tenant capability, which the session issuer mints after it has verified who is signed in. Details: [tasks](../../specs/001-tenant-capability/tasks.md), [verification](../verification/tenant-capability.md).

- **0085** switches the requirement on.
- **0083** lets a treatment reminder be assigned to a colleague. Before, it was refused whenever an issuer was in use.
- **0084** keeps the worker's stored-file checks running. Without it, the switch would have stopped them without an error: they would have found no report and called the job a success.
- **The tests** now run with the requirement on. Every table with a tenant policy and every database function the application can call is tried with a forged organization.

**Before 0085 is applied anywhere, the session issuer must be running and the API must have its address.** In the other order, every signed-in request answers 503 until it does ([runbook](../ops/api-hosting.md#the-session-issuer-comes-before-migration-0085)). All three migrations are labelled `breaking`, so a release needs an outage window.

Still required before any real data: the evaluation worker's own capability (R3), and the issuer's response time and seven clean days, both measured on the new staging environment (D4, D7).

Nothing is applied in AWS. Synthetic data only; not approved for clinical use.
