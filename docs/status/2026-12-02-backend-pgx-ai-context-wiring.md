# Spec 061: Backend PGx AI Context Wiring

Date: 2026-12-02

- Added `PgxAiContextModule` (`apps/backend/src/pgx-ai-context/`) wiring `apps/backend` to `@telesphoros/ai-service`'s `projectAiPgxContext`, `verifyAgainstPgxContext` (`P1`–`P5`), and `queryZoneKGrounding` with zero LLM calls, zero DB migrations, and `PGX_CLINICAL_HOLD_LIFTED` untouched.
- Added read-only endpoints gated by `@RequiresPipelineOrSyntheticAssessment()` and `@Roles(...CLINICAL_READ_ROLES)`:
  - `GET /patients/:id/pgx-ai-context` (deterministic identifier-stripped `AiPgxContext` projection or fail-closed `held` with `holdReasons`)
  - `POST /patients/:id/pgx-ai-context/verify-draft` (`P1`–`P5` deterministic draft verification against the patient's projected `AiPgxContext`)
  - `GET /pgx-ai-context/grounding` (zero-PHI Zone K grounding lookup over verified guideline rows and listed gene modifiers)
- Exported `GenomicProfileService` from `GenomicProfileModule`, registered `PgxAiContextModule` in `AppModule`, registered `PgxAiContextController` in `input-boundary.interceptor.spec.ts`, and updated `apps/backend/test/route-set.json`.
- Added synthetic unit tests (`pgx-ai-context.mapper.spec.ts` and `pgx-ai-context.service.spec.ts`) covering deterministic projection, fail-closed holds, all `P1`–`P5` sensors, and verified-only Zone K grounding.
