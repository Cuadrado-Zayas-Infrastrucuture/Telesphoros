import { z } from 'zod';
import type { HelpAnswer } from '@telesphoros/help-content';
import type { AppLanguage } from '@/lib/appLanguage';

/**
 * Spec 053 slice C4c (plan-slice-c4.md section 6, on the AI assistance page per plan-slice-c1b.md): when the page asks the server's help lane,
 * and how it reads the reply. The route answers with a released model answer or the curated one; anything else (503 while Help's model is
 * off, any other status, a network failure, no reply by the deadline) means the page shows its own curated answer, with no error.
 */

/** The lane's deadline is 15 seconds (HELP_LIMITS.deadlineMs); the page waits one more. */
export const ROUTE_DEADLINE_MS = 16_000;

/** How the help lane cites a glossary entry (spec 053 C4a5-D1): its id behind this prefix, which no article id starts with. */
export const GLOSSARY_CITATION_PREFIX = 'word-';

/** The label on every released model answer (FR-H6, R4): the lane's HELP_LABEL, and the route's reply must carry exactly it. */
export const MODEL_LABEL = 'Written by an assistant from the articles below.';

/**
 * The lane's own rule for asking its model (help-lane.md section 2): a good match, not a refusal or the closest three, with at least one
 * article signed by two pharmacists among the hits (HC-D4). English only (HC-D3). While every article is a draft, this is never true, so the page
 * never calls the route. The server applies the same rule again; this only saves a call that could not be answered.
 */
export function modelMayAnswer(answer: HelpAnswer, language: AppLanguage): boolean {
  if (language !== 'en' || answer.kind !== 'quote') return false;
  return [answer.hit, ...answer.more].some((hit) => hit.kind === 'article' && hit.article.status === 'signed' && hit.article.signedBy.length >= 2);
}

const modelAnswerSchema = z.strictObject({
  kind: z.literal('model'),
  label: z.literal(MODEL_LABEL),
  sentences: z.array(z.string().min(1).max(400)).min(1).max(6),
  cited: z.array(z.string().regex(/^[a-z0-9-]{1,64}$/)).min(1),
  links: z.array(z.strictObject({ screen: z.string(), label: z.string() })),
});
export type ModelAnswer = z.infer<typeof modelAnswerSchema>;

type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * Asks the route once, with the question and the page the person came from. Returns the released model answer, or null for everything else:
 * the curated answer from the server, a refusal of any kind, an error or the deadline. Nothing is stored.
 */
export async function askHelpRoute(apiFetch: ApiFetch, question: string, pathname: string, deadlineMs = ROUTE_DEADLINE_MS): Promise<ModelAnswer | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), deadlineMs);
  try {
    const init: RequestInit = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, pathname }), signal: abort.signal };
    const response = await apiFetch('/api/v1/help/answer', init);
    if (!response.ok) return null;
    const parsed = modelAnswerSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
