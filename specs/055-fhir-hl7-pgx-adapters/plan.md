# Plan 055: `@telesphoros/fhir-utils` Vertical Slice

1. Replace empty `packages/fhir-utils/.gitkeep` with a workspace package (`package.json`, `tsconfig.json`, `tsup.config.ts`) matching workspace dependency versions.
2. Implement `src/terminology.ts`, `src/contracts.ts`, `src/call-parser.ts`, `src/fhir/order-builder.ts`, `src/fhir/result-parser.ts`, `src/hl7v2/order-builder.ts`, `src/hl7v2/result-parser.ts`, and `src/index.ts`.
3. Add synthetic-only conformance fixtures and Vitest suites under `packages/fhir-utils/test/`.
4. Update `packages/README.md` and add `docs/status/2026-12-01-fhir-hl7-pgx-adapters.md`.
5. Verify with `pnpm install`, `pnpm format`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm status:index`, `status-fragments.test.mjs`, `doc-links.test.mjs`, `pnpm test:ci-config`, `pnpm check:workflows`, and `pnpm test:infra`.
