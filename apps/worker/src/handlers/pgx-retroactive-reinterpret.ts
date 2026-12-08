import { JobError, buildReinterpretationDetectedIssue, classifyReinterpretationDiff, pgxRetroactiveReinterpret, type RegisteredJob } from '@telesphoros/jobs';
import type { HandlerDeps } from '../deps';

/**
 * Dormant dry-run consumer for `pgx.retroactive-reinterpret`:
 * - Not registered in `main.ts` until a reviewed migration and clinical sign-off activate it.
 * - Strictly refuses `dryRun: false` (fail-closed) so no historical clinical record is ever mutated.
 * - Emits one PHI-safe summary log line with total scanned, materially changed, and alert counts.
 */
export function pgxRetroactiveReinterpretDryRunJob(deps: HandlerDeps): RegisteredJob {
  return {
    definition: pgxRetroactiveReinterpret,
    handler: async ({ job, workerId, signal }) => {
      const payload = pgxRetroactiveReinterpret.payload.parse(job.payload);
      if (!payload.dryRun) {
        throw new JobError('dry-run-only', false);
      }
      if (!deps.data.loadReinterpretationCandidates) {
        throw new JobError('reinterpretation-data-unconfigured', false);
      }

      const candidates = await deps.data.loadReinterpretationCandidates(job.id, workerId, payload.targetKnowledgeSetId);
      const reinterpretedAt = new Date().toISOString();
      let alertCount = 0;

      for (const candidate of candidates) {
        if (signal.aborted) {
          throw new JobError('handler-aborted', true);
        }
        const classification = classifyReinterpretationDiff(candidate.priorSnapshot, candidate.reEvaluatedSnapshot);
        if (!classification.materiallyChanged) continue;

        const alert = buildReinterpretationDetectedIssue({
          patientRef: candidate.patientRef,
          drug: candidate.drug,
          genes: candidate.genes,
          ...(candidate.implicatedMedicationRefs ? { implicatedMedicationRefs: candidate.implicatedMedicationRefs } : {}),
          provenance: {
            cpicVersion: payload.targetCpicVersion,
            ontologyHash: payload.targetKnowledgeSetId,
            manifestHash: payload.targetManifestSha256 ?? candidate.manifestHash,
            ...(payload.targetModifierSetHash ? { modifierSetHash: payload.targetModifierSetHash } : {}),
            priorRecordId: candidate.recordId,
            reinterpretedAt,
            materialChangeType: classification.materialChangeType,
          },
          classification,
        });
        if (alert) alertCount += 1;
      }

      deps.log('info', 'pgx-retroactive-reinterpret-dry-run', {
        jobId: job.id,
        jobType: job.type,
        count: alertCount,
        outcome: 'dry-run',
      });
    },
  };
}
