import { ErrorCode, evaluationSummaryDtoSchema, knowledgeDiffDtoSchema, paginatedSchema, type KnowledgeDiffDto } from '@telesphoros/shared-types';
import { NotSignedInError, SessionEndedError } from '@/auth/AuthProvider';
import { SubmitError, type ApiFetch } from '@/lib/api';
import { getPatient } from '@/lib/patientDemographics';

/** How many stale-knowledge evaluations the worklist lists; the rest are counted. */
export const KNOWLEDGE_UPDATES_SHOWN = 5;

export interface KnowledgeUpdateRow {
  evaluationId: string;
  patientId: string;
  label: string | null;
  evaluatedWith: string;
}

export type KnowledgeUpdates = { state: 'off' } | { state: 'listed'; total: number; rows: KnowledgeUpdateRow[] };

const LIST_FAILED = 'Guideline updates could not be loaded.';
const DIFF_FAILED = 'Could not compare against current guidelines.';

/**
 * Spec 061 Slice 2: current evaluations whose base knowledgeSetId differs from the currently loaded set,
 * across the organization, in the server's order. Mirrors `readHeldResults` (WL-1 to WL-9).
 */
export async function readKnowledgeUpdates(apiFetch: ApiFetch, signal: AbortSignal): Promise<KnowledgeUpdates> {
  const response = await apiFetch(`/api/v1/evaluations?current=true&knowledgeStatus=changed&page=1&pageSize=${KNOWLEDGE_UPDATES_SHOWN}`, { signal });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (response.status === 503 && failure?.error?.code === ErrorCode.PIPELINE_DISABLED) return { state: 'off' };
    throw new SubmitError(LIST_FAILED, response.status);
  }
  const page = paginatedSchema(evaluationSummaryDtoSchema).parse(await response.json());
  const unexpected = page.meta.page !== 1 || page.data.length > KNOWLEDGE_UPDATES_SHOWN || page.data.some((evaluation) => !evaluation.current);
  if (unexpected) throw new SubmitError(LIST_FAILED);
  const patients = [...new Set(page.data.map((evaluation) => evaluation.patientId))];
  const labels = new Map(await Promise.all(patients.map(async (id) => [id, await labelOf(apiFetch, id, signal)] as const)));
  return {
    state: 'listed',
    total: page.meta.total,
    rows: page.data.map((evaluation) => ({
      evaluationId: evaluation.id,
      patientId: evaluation.patientId,
      label: labels.get(evaluation.patientId) ?? null,
      evaluatedWith: evaluation.advisory.knowledge?.evaluatedWith ?? evaluation.knowledgeSetId,
    })),
  };
}

/**
 * Spec 061 Slice 2: read-only deterministic comparison of one stored evaluation against currently loaded signed knowledge.
 */
export async function getEvaluationKnowledgeDiff(apiFetch: ApiFetch, evaluationId: string, signal?: AbortSignal): Promise<KnowledgeDiffDto> {
  try {
    const response = await apiFetch(`/api/v1/evaluations/${encodeURIComponent(evaluationId)}/knowledge-diff`, { signal });
    if (!response.ok) throw new SubmitError(DIFF_FAILED, response.status);
    return knowledgeDiffDtoSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(DIFF_FAILED);
  }
}

async function labelOf(apiFetch: ApiFetch, id: string, signal: AbortSignal): Promise<string | null> {
  try {
    return (await getPatient(apiFetch, id, signal)).label;
  } catch {
    return null;
  }
}
