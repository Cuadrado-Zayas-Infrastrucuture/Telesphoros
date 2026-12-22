# CPIC Schema 1.5 row-level clinical predicates and fail-closed evaluation

Date: 2026-12-21

- Extended `@telesphoros/cpic-schema` to schema version `1.5` (fully backward compatible with `1.2`, `1.3`, and `1.4`) adding validated row-level `whenPredicates` (`activityScores`, `weightKg`, `genePresence: 'result' | 'no-result'`), file-level `context.weightKg`, exact integer-thousandths numeric comparison (`toThousandths` / `hasAtMostThreeDecimals`), and pairwise disjointness helpers (`numericRangesOverlap`, `activityScorePredicatesOverlap`, `guidelineContextsOverlap`, `rowPredicatesOverlap`).
- Updated `knowledge-loader.ts`, `knowledge-set.ts`, and `coverage-diff.ts` to recognize schema `1.5` identifiers, refuse semantically overlapping guideline contexts in the same `(drug, genes)` group, validate `activityScores` targets against activity-mapping genes, and ensure partial `no-result` rows never mask missing full-phenotype coverage gaps in production mode.
- Updated `recommendation-engine.ts` (`evaluateGuideline` and `matchesGuidelineContext`) to evaluate activity score, weight, and explicit curated `no-result` predicates with strict `matched.length === 1` fail-closed semantics (never guessing missing scores/weights, never matching `unresolved` genes to `no-result` rows, and preserving `REASON_PRECEDENCE` so holds win over abstention).
- Extended `evaluationContextSchema`, `evaluationContextDtoSchema`, `evaluations.controller.ts` (`knowledge-diff` strict query parsing), and `evaluations.service.ts` to carry optional `weightKg` cleanly without altering `REASON_CODES` or database migrations.

Synthetic data only; not approved for clinical use.
