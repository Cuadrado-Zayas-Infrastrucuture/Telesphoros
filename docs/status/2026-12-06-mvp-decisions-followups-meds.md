# Unblock Clinician Decisions and Follow-Ups for Synthetic MVP
Date: 2026-12-06

Opened `ClinicianDecisionsController` (`GET`/`POST /api/v1/evaluation-results/:id/clinician-decisions`) under `SYNTHETIC_ASSESSMENT=enabled` via `@RequiresPipelineOrSyntheticAssessment()`, and updated `FollowupsService.recordingEnabled()` so `FOLLOWUP_WRITES=enabled` operates in synthetic staging/MVP (`SYNTHETIC_ASSESSMENT=enabled`) even when `NODE_ENV=production` while staying fail-closed in clinical production.

## Changes
- **Clinician decisions (`apps/backend/src/lab-reports/clinician-decisions.controller.ts`):** Switched the class gate from `@RequiresPipeline()` to `@RequiresPipelineOrSyntheticAssessment()` (keeping 401/403 RBAC order and 503 `PIPELINE_DISABLED` when both switches are off) and updated `apps/backend/test/route-set.json`.
- **Follow-up recording switch (`apps/backend/src/patient-followups/patient-followups.module.ts`):** Permitted `FOLLOWUP_WRITES=enabled` when `NODE_ENV !== 'production'` or `SYNTHETIC_ASSESSMENT === 'enabled'`, preserving `paused` / `503 followup-writes-paused` whenever `FOLLOWUP_WRITES=disabled` or in non-synthetic production.
- **Verification:** Extended `clinician-decisions.e2e-spec.ts`, `patient-followups.e2e-spec.ts`, and `synthetic-assessment.e2e-spec.ts` to verify end-to-end decision + medication + linked follow-up flows under `SYNTHETIC_ASSESSMENT=enabled` (`NODE_ENV=production`) and fail-closed `503` controls when disabled.
