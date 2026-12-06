# Schema 1.4 context-aware structured assessment (Ontology Slice S1)

Date: 2026-12-06

Wired optional Schema `1.4` clinical context (`indicationCode`, `population`, `route`) through `POST /api/v1/reports/:id/structured-assessment`, `EvaluationsService.assessStructured` / `storeStructured`, and `EvaluationDto`:

- Added `evaluationContextDtoSchema`, `structuredAssessmentRequestSchema`, and optional `evaluationContext` on `evaluationDtoSchema` (inherited by `evaluationSummaryDtoSchema`) in `packages/shared-types/src/lab-report.ts`.
- Updated `StructuredAssessmentController` (`apps/backend/src/lab-reports/structured-assessment.controller.ts`) to accept an optional strictly validated JSON body (`{ context?: { indicationCode, population, route } }`), preserving bodyless and `{}` callers.
- Updated `EvaluationsService.buildStructured` (`apps/backend/src/lab-reports/evaluations.service.ts`) to bind supplied context into `binding.evaluationContext` (automatically included in `evaluationIdentityKey` and reused by `knowledgeDiff`) and pass `{ context }` to `evaluate()`. Omitting context preserves exact legacy hashes and fail-closed `knowledge-gap` holds on context-scoped guidelines.
- Added `apps/backend/src/lab-reports/structured-assessment-context.spec.ts` proving PCI vs. Stroke context disambiguation, idempotency, fail-closed context holds, `knowledgeDiff` context reuse, Schema `1.4` CNV/allele-carrier/quantitative-activity end-to-end assessment, and strict request validation.

`knowledge/cpic/` remains empty pending clinical sign-off; all tests use synthetic fixtures only.
