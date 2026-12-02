# CI Slice B: 3-way sharding for backend service profiles and parallel browser runners

Date: 2026-12-01

## What changed
- Sharded `service-memory`, `service-postgres`, and `service-postgres-s3` into 3 isolated Jest shards (`--shard=1/3..3/3`, `fail-fast: false`) in `.github/workflows/ci.yml`, each on its own PostgreSQL 16 container, Moto emulator, and shared 30-minute deadline watchdog (`maxWorkers: 1` preserved per shard).
- Extended `.github/ci/service-evidence.mjs` and `.github/ci/service-layout.mjs` so `database-and-storage` verifies all 3 shards of every expected profile: exact shard identity, pairwise disjoint suite lists across shards, exact 1-to-1 coverage of all three recovery metric files across the shards, and unchanged SHA-256 hashes and deadline checks.
- Split `browser` into three parallel runners (`browser-mobile`, `browser-desktop`, `browser-demo`) behind the required `browser` joining gate, adding `e2e:mobile` and `e2e:desktop` scripts to `apps/frontend/package.json`.
- Updated `.github/ci/service-isolation.test.mjs`, `.github/ci/guard.test.mjs`, `.github/ci/scope.test.mjs`, `.github/ci/cache.test.mjs`, and `.github/ci/can-go-red.test.mjs` with matching positive and negative controls.
