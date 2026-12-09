import { patientLinkDtoSchema } from '@telesphoros/shared-types';
import { NotSignedInError, SessionEndedError } from '@/auth/AuthProvider';
import { SubmitError, type ApiFetch } from './api';

/**
 * One report's link to its patient (`GET /api/v1/reports/:id/patient-link`): where the link stands for the file the report holds NOW.
 * `unverified` also covers "decided for an earlier file", when `staleDecision` is true and `decision` is the earlier one. No new endpoint:
 * the route already exists (route-set.json, gate `pipeline`, clinician/reader/reviewer).
 */
export async function readPatientLink(apiFetch: ApiFetch, reportId: string, signal?: AbortSignal) {
  try {
    const response = await apiFetch(`/api/v1/reports/${encodeURIComponent(reportId)}/patient-link`, { signal });
    if (!response.ok) throw new SubmitError('Report link could not be loaded. Please retry.', response.status);
    const link = patientLinkDtoSchema.parse(await response.json());
    if (link.reportId.toLowerCase() !== reportId.toLowerCase()) throw new SubmitError('Report link did not match the report.');
    return link;
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError('Report link could not be loaded. Please retry.');
  }
}
