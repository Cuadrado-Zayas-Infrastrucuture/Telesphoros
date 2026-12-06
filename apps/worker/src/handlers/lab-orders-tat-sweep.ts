import { labOrdersTatSweep, type RegisteredJob } from '@telesphoros/jobs';
import type { HandlerDeps } from '../deps';

/**
 * `lab-orders.tat-sweep`: marks open PGx lab orders that have crossed their turnaround-time SLA deadline via
 * `job_lab_orders_tat_sweep` (migration 0081). Idempotent on already-stamped orders and writes no PHI to logs.
 */
export function labOrdersTatSweepJob(deps: HandlerDeps): RegisteredJob {
  return {
    definition: labOrdersTatSweep,
    handler: async ({ job, workerId }) => {
      const result = await deps.data.sweepLabOrderTat(job.id, workerId);
      deps.log('info', 'lab-orders-tat-swept', { jobId: job.id, jobType: job.type, count: result.breachedCount });
    },
  };
}
