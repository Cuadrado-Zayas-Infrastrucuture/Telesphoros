import { z } from 'zod';
import { defineJob, ID_STRING } from './registry';

/**
 * The production job types. The API never enqueues these directly: the first is scheduled by the database (`job_schedules`), the second is the outbox route of
 * `report.file-committed`, and the third is scheduled. A new type is a new line here, a route or schedule row in a migration, and a handler in the worker.
 */

/** Closes abandoned upload attempts of one organization and returns their quota (hourly per organization). Deletes nothing from the bucket. */
export const uploadsSweep = defineJob({ type: 'uploads.sweep', payload: z.strictObject({}), maxAttempts: 5, leaseSeconds: 60, timeoutSeconds: 120 });

/** Re-reads the stored object VERSION a report is pinned to and compares size, content type and SHA-256 with the report (after every committed upload). */
export const filesVerifyStored = defineJob({
  type: 'files.verify-stored',
  payload: z.strictObject({ reportId: z.string().uuid(), requestId: z.string().regex(ID_STRING).optional() }),
  maxAttempts: 5,
  leaseSeconds: 60,
  timeoutSeconds: 300,
});

/** The integrity re-check: up to a bounded number of an organization's reports not checked for a long time (daily per organization). */
export const filesVerifyStale = defineJob({ type: 'files.verify-stale', payload: z.strictObject({}), maxAttempts: 3, leaseSeconds: 60, timeoutSeconds: 1800 });

/** Stamps open PGx lab orders that have exceeded their SLA tier deadline (`rapid-24h`, `expedited-48h`, `standard-5d`). */
export const labOrdersTatSweep = defineJob({ type: 'lab-orders.tat-sweep', payload: z.strictObject({}), maxAttempts: 5, leaseSeconds: 60, timeoutSeconds: 120 });

export const PRODUCTION_JOBS = [uploadsSweep, filesVerifyStored, filesVerifyStale, labOrdersTatSweep] as const;

/** Inactive H1 definition: not in PRODUCTION_JOBS and not registered by any worker. Exact execution policy is reviewed before H3 activation. */
export const evaluationRequest = defineJob({
  type: 'evaluations.request',
  payload: z.strictObject({ requestId: z.string().uuid() }),
  maxAttempts: 5,
  leaseSeconds: 60,
  timeoutSeconds: 120,
});

const SHA256_HEX = /^[a-f0-9]{64}$/;

/**
 * Inactive definition: not in PRODUCTION_JOBS and not registered by any worker until a reviewed migration
 * and clinical sign-off activate background retroactive PGx re-interpretation on guideline/manifest updates.
 */
export const pgxRetroactiveReinterpret = defineJob({
  type: 'pgx.retroactive-reinterpret',
  payload: z.strictObject({
    targetKnowledgeSetId: z.string().regex(SHA256_HEX),
    targetCpicVersion: z.string().min(1).max(32),
    targetManifestSha256: z.string().regex(SHA256_HEX).optional(),
    targetModifierSetHash: z.string().regex(SHA256_HEX).optional(),
    dryRun: z.boolean().default(true),
  }),
  maxAttempts: 3,
  leaseSeconds: 120,
  timeoutSeconds: 600,
});
