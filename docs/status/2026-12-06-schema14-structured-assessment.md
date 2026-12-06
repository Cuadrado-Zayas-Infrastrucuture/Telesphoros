# Schema 1.4 biology pathways in structured assessment and context-scoped knowledge diff (MVP Slice 2)
Date: 2026-12-06

Unblocked Schema `1.4` clinical evaluation pathways in structured assessment and read-only knowledge diff without weakening fail-closed holds:

- Extended `planStructuredAssessment` (`apps/backend/src/lab-reports/structured-assessment.ts`) to admit copy-number diplotypes (`copyNumberSupport` with unambiguous `xN` allele copy-count match), `allele-carrier` calls (when `carrierState` is explicitly provided and the map method is `allele-carrier`), and `quantitative-activity` calls (when the map method is `quantitative-activity`), while holding whenever knowledge is absent, mismatched, or ambiguous.
- Added optional `carrierState` (`positive` / `negative`) to the `allele` call branch of `syntheticPgxCallSchema` (`packages/shared-types/src/synthetic-pgx.ts`).
- Updated `EvaluationsController.knowledgeDiff` and `EvaluationsService.knowledgeDiff` (`apps/backend/src/lab-reports/evaluations.service.ts`) to forward validated Schema `1.4` `EvaluationContext` predicates (`indicationCode`, `population`, `route`) or stored binding context into `evaluate()`.
