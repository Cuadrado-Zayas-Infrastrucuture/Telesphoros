# Tenant isolation is ready to be enforced, and still off

Date: 2026-12-19

The database can require proof of the organization (a short-lived tenant capability from the session issuer) and refuse the bare setting an attacker could forge. That requirement is still **off**. This change closes what would have broken when it is switched on. Details: [tasks](../../specs/001-tenant-capability/tasks.md), [verification](../verification/tenant-capability.md).

- **The restore check** proves isolation in either mode. Before, it would have called a healthy restore broken.
- **`tenant-use-terms`** gets a capability over the operator connection, so it now needs `DATABASE_MIGRATOR_URL` as well as `DATABASE_URL`, and refuses an organization that is not registered and active.
- **A missing capability** is answered 503 "unavailable", not 403 "forbidden", once the database requires one. A person the issuer refused still gets 403.
- **Local review, the browser storage suite and the container rehearsal** run with a real issuer.
- **The whole PostgreSQL suite** can run with enforcement on: `TEST_BINDING_MODE=capability`. CI still runs it with enforcement off.

Still open before enforcement: a reminder assigned to a colleague is refused whenever an issuer is in use (R7, needs a migration). Before any real data: the evaluation worker's own capability (R3), and the two staging measurements (D4, D7), which the founder moved to the new staging environment.

No migration, no Terraform change, nothing applied in AWS. Synthetic data only; not approved for clinical use.
