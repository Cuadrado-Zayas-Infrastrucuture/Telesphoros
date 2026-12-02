# Plan 059: `AiPgxContext` Projector & PGx Context Sensors

1. Add `apps/ai-service/src/pgx-context/{schema.ts,projector.ts,sensors.ts,zone-k-grounding.ts,index.ts}`.
2. Re-export the pure surface from `apps/ai-service/src/index.ts`.
3. Add synthetic-only Vitest suite `apps/ai-service/test/pgx-context.test.ts`.
4. Add `docs/status/2026-12-02-ai-pgx-context-sensors.md`.
5. Verify with `pnpm format`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm --filter @telesphoros/ai-service test`, `pnpm test:ci-config`, `pnpm check:workflows`, and `pnpm test:image`.
