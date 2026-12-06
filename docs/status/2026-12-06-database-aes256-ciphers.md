# The database link offers AES-256-GCM only (post-quantum plan, slice D)
Date: 2026-12-06

Slice D of [the post-quantum plan](../design/plans/post-quantum-readiness.md). With `DATABASE_SSL=require`, the API, the worker and the tools
now offer the database only AES-256-GCM: `TLS_AES_256_GCM_SHA384` in TLS 1.3, and the two forward-secret ECDHE AES-256-GCM suites in TLS 1.2.
A server offering only AES-128 is refused. `pg_dump` and `pg_restore` cannot be restricted (libpq has no such client setting) and take the
server's choice. Staging is unchanged until a release carries it; [database.md](../database.md#database-tls) has the details.
