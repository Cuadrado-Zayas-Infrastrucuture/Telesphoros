# Spec 059: Deterministic AiPgxContext Projector & PGx Context Sensors

Date: 2026-12-02

Added `apps/ai-service/src/pgx-context/` (`projectAiPgxContext`, `verifyAgainstPgxContext` sensors `P1`–`P5`, and zero-PHI `queryZoneKGrounding`) with deterministic JSON-LD/SHA-256 context projection, direct-identifier refusal, and synthetic Vitest coverage while leaving the clinical hold and model adapters unchanged.
