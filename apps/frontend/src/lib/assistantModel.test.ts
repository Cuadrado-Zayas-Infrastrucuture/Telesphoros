import { describe, expect, it, vi } from 'vitest';
import { answerForHit, HELP_EN, type HelpAnswer, type HelpArticle } from '@telesphoros/help-content';
import { askHelpRoute, MODEL_LABEL, modelMayAnswer } from './assistantModel';

// Spec 053 slice C4c (plan-slice-c4.md section 6): when Help asks the server's help lane, and how it reads the reply. Hand-written
// expectations from help-lane.md section 2 (the lane's own rule) and FR-H6 (the label).
const signedArticle = HELP_EN.articles.find((article) => article.id === 'held-results')!;
const draft: HelpArticle = { ...signedArticle, status: 'draft', signedBy: [] };
const signer = (name: string) => ({ name, role: 'pharmacist', date: '2026-12-01' });
const signedBy = (count: number): HelpArticle => ({ ...signedArticle, status: 'signed', signedBy: Array.from({ length: count }, (_, i) => signer(`Pharmacist ${i + 1}`)) });
const quoting = (article: HelpArticle): HelpAnswer => answerForHit({ kind: 'article', article });

const MODEL = { kind: 'model', label: MODEL_LABEL, sentences: ['A held result is not shown until it is reviewed.'], cited: ['held-results'], links: [] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('when the model may answer (help-lane.md section 2)', () => {
  it('only for a good match with an article signed by a pharmacist, in English', () => {
    expect(modelMayAnswer(quoting(signedBy(1)), 'en')).toBe(true);
    expect(modelMayAnswer(quoting(signedBy(2)), 'en')).toBe(true);
    expect(modelMayAnswer(quoting(draft), 'en')).toBe(false);
    expect(modelMayAnswer(quoting(signedBy(0)), 'en')).toBe(false);
    expect(modelMayAnswer(quoting(signedBy(1)), 'es')).toBe(false);
  });

  it('never for a refusal or the closest three', () => {
    expect(modelMayAnswer({ kind: 'refusal', patientLink: null }, 'en')).toBe(false);
    expect(modelMayAnswer({ kind: 'closest', hits: [{ kind: 'article', article: signedBy(2) }] }, 'en')).toBe(false);
  });

  it('is true for the product’s articles today: every one is signed (2026-12-14), so a good English match may call the route', () => {
    expect(HELP_EN.articles.every((article) => modelMayAnswer(quoting(article), 'en'))).toBe(true);
  });
});

describe('asking the route', () => {
  it('posts only the question and the page, and returns a released model answer', async () => {
    const apiFetch = vi.fn(async () => json(MODEL));
    expect(await askHelpRoute(apiFetch, 'what is a held result', '/workspace')).toEqual(MODEL);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const [path, init] = apiFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/v1/help/answer');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ question: 'what is a held result', pathname: '/workspace' });
  });

  it('returns nothing for the curated answer, a 503 while off, any other status, a reply without the label, or a network failure', async () => {
    const replies = [
      async () => json({ kind: 'curated', answer: { kind: 'closest', hits: [] } }),
      async () => json({ statusCode: 503, error: 'Service Unavailable' }, 503),
      async () => json(MODEL, 500),
      async () => json({ ...MODEL, label: 'Written by Help.' }),
      async () => json({ ...MODEL, sentences: [] }),
      async () => {
        throw new TypeError('network');
      },
    ];
    for (const reply of replies) expect(await askHelpRoute(vi.fn(reply), 'held result', '/workspace')).toBeNull();
  });

  it('gives up at the deadline and returns nothing', async () => {
    const neverAnswers = (_path: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('x'))));
    const slow = vi.fn(neverAnswers);
    expect(await askHelpRoute(slow, 'held result', '/workspace', 20)).toBeNull();
  });
});
