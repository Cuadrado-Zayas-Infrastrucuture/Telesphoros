import { drugListResponseSchema, drugResolveResponseSchema, drugSearchResponseSchema, type DrugListInfo, type DrugSearchSuggestion } from '@telesphoros/shared-types';
import { type ApiFetch, SubmitError } from './api';

/**
 * Drug search against the server's verified list (the browser no longer downloads the 2.8 MB bundled list). A 503 means the list is
 * not installed, so the caller can say so instead of failing; a 404 on resolve means the code is not listed. Other failures are thrown,
 * including an aborted request and a lost session, exactly as the other readers in this folder throw them.
 */
export async function readDrugList(apiFetch: ApiFetch, patientId: string): Promise<DrugListInfo | 'unavailable'> {
  try {
    const res = await apiFetch(`/api/v1/patients/${patientId}/medications/drugs`, { headers: { accept: 'application/json' } });
    return drugListResponseSchema.parse(await res.json()).list;
  } catch (error) {
    if (error instanceof SubmitError && error.status === 503) return 'unavailable';
    throw error;
  }
}

export async function searchDrugs(apiFetch: ApiFetch, patientId: string, q: string, limit = 7, signal?: AbortSignal): Promise<DrugSearchSuggestion[]> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  const res = await apiFetch(`/api/v1/patients/${patientId}/medications/drugs/search?${params}`, { headers: { accept: 'application/json' }, signal });
  return drugSearchResponseSchema.parse(await res.json()).items;
}

export async function resolveDrug(apiFetch: ApiFetch, patientId: string, rxcui: string): Promise<DrugSearchSuggestion | null> {
  try {
    const res = await apiFetch(`/api/v1/patients/${patientId}/medications/drugs/${rxcui}`, { headers: { accept: 'application/json' } });
    return drugResolveResponseSchema.parse(await res.json()).item;
  } catch (error) {
    if (error instanceof SubmitError && error.status === 404) return null;
    throw error;
  }
}
