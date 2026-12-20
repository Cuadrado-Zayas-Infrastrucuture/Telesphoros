# A dropped database connection no longer stops the API

Date: 2026-12-19

- **The defect.** When PostgreSQL dropped a connection while a request was using it (a failover, a restart, the idle-in-transaction limit), the whole API process ended, and every other request in it with it. The pool listened for errors only on connections nobody was using.
- **The fix.** `apps/backend/src/db/lost-connections.ts` listens on each connection from the moment it is opened. The API's pool, the ledger verifier's and the restore check's use it. The request that was using the connection still fails; the others go on, and the next request gets a new connection.
- **The log line** is `database-connection-lost`, once for every lost connection, in use or idle. It replaces `database-idle-client-error`, which no alarm or document used. It carries the error's class and code, never the driver's message.
- **Not changed.** The session issuer and the two background workers use their pools one statement at a time, where the driver's pool already listens.
- **Tests.** `apps/backend/test/db/lost-connections.pg-spec.ts` ends real connections between two statements and during one, for `withTenant`, `withCatalog` and a ledger walk.
