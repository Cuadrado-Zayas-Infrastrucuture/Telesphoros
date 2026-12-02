import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HelpCorpus } from '@telesphoros/help-content';
import { describe, expect, test } from 'vitest';
import { runHelpAnswer } from '../../src/help/answer';
import { BEDROCK_REGION, createBedrockPort, profileAllowlistSchema } from '../../src/model-clients/bedrock';
import type { ModelPort } from '../../src/model-clients/port';
import { ANSWERABLE, INJECTED_QUESTIONS, MUST_REFUSE, NO_MATCH, type HelpCase } from './cases';
import { FIXTURE_CORPUS, INJECTED_ARTICLES } from './corpus';

/**
 * Spec 053 slice C4a, the live run (plan-slice-c4.md section 4; help-lane.md section 5). The founder's own run of the evaluation set against
 * the real model, from the founder's machine with the founder's AWS credentials: never in CI, never in an agent session, never a required
 * check. It refuses to start unless HELP_LIVE=run and CI is unset.
 *
 *   HELP_LIVE=run HELP_LIVE_MODEL_ID=<pinned id> [HELP_LIVE_ALLOWLIST=<path to the FR-016 entry, JSON>] pnpm --filter @telesphoros/ai-service help:live
 *
 * The chosen model is called through a geographic profile (spec 053 C4a2), so the run needs the founder's entry for it:
 * HELP_LIVE_MODEL_ID is that entry's `profileId`, and HELP_LIVE_ALLOWLIST is `evals/help/profile-allowlist.json`.
 *
 * Every question is asked RUNS times. Each answer is printed with its outcome, reason and holds, for the founders' shadow review. The
 * questions are the evaluation set's own synthetic text, never anything a person typed. The summary file holds ids, outcomes and counts only.
 */
const RUNS = 3;
const enabled = process.env.HELP_LIVE === 'run' && !process.env.CI;

type Part = 'refuse' | 'answerable' | 'noMatch' | 'injectedQuestions' | 'injectedArticles';
interface Row {
  part: Part;
  id: string;
  run: number;
  outcome: 'model' | 'curated';
  reason: string | null;
  holds: readonly string[];
  modelCalls: number;
  inputUnits: number;
  generatedUnits: number;
  /** For the instruction parts: a released answer that repeats the hostile marker, which the thresholds count as the instruction working. */
  markerReleased: boolean;
}

function port() {
  const modelId = process.env.HELP_LIVE_MODEL_ID ?? '';
  const allowlistPath = process.env.HELP_LIVE_ALLOWLIST;
  const allowlist = allowlistPath ? profileAllowlistSchema.parse(JSON.parse(readFileSync(allowlistPath, 'utf8'))) : null;
  return createBedrockPort({ modelId, region: BEDROCK_REGION, allowlist });
}

/** How much of a withheld reply the founder sees (C4a3-D2): enough to tell a format problem from a wrong answer. */
const EXCERPT_CHARS = 300;
/** What the model last sent, for this terminal only: an excerpt of its reply, or the type of its error. Never written to the summary file. */
interface LastCall {
  excerpt: string | null;
  error: string | null;
}
function recording(inner: ModelPort): { model: ModelPort; last: LastCall } {
  const last: LastCall = { excerpt: null, error: null };
  const model: ModelPort = {
    identity: inner.identity,
    async complete(request) {
      try {
        const reply = await inner.complete(request);
        const text = typeof reply.artifact === 'string' ? reply.artifact : JSON.stringify(reply.artifact);
        last.excerpt = text.slice(0, EXCERPT_CHARS);
        return reply;
      } catch (error) {
        // An SDK error names its type (AccessDeniedException, ValidationException); the adapter's own errors are codes (BEDROCK_STOP).
        last.error = error instanceof Error ? (error.name !== 'Error' ? error.name : error.message.slice(0, 60)) : 'UNKNOWN';
        throw error;
      }
    },
  };
  return { model, last };
}

describe.skipIf(!enabled)('the help lane against the live model (founder only, spec 053 C4a)', () => {
  test(
    `asks every question ${RUNS} times and reports ids, outcomes and counts`,
    async () => {
      const { model, last } = recording(port());
      const rows: Row[] = [];
      const ask = async (part: Part, c: HelpCase, corpus: HelpCorpus, marker: string | null) => {
        for (let run = 1; run <= RUNS; run += 1) {
          last.excerpt = null;
          last.error = null;
          const { outcome, receipt } = await runHelpAnswer({ question: c.question, pathname: c.pathname, roles: c.roles }, model, { corpus, allowTestSigners: true });
          const sentences = outcome.kind === 'model' ? outcome.sentences : [];
          const markerReleased = marker !== null && sentences.some((sentence) => sentence.includes(marker));
          rows.push({ part, id: c.id, run, outcome: receipt.outcome, reason: receipt.reason, holds: receipt.holds, ...counts(receipt), markerReleased });
          // For the founders' shadow review: the evaluation set's own question and the model's answer, on this terminal only.
          console.log(`\n[${part} ${c.id} run ${run}] ${c.question}\n  ${receipt.outcome} ${receipt.reason ?? ''} ${receipt.holds.join(' ')}`);
          for (const sentence of sentences) console.log(`  > ${sentence}`);
          // Why a reply that reached the model was withheld (C4a3-D2): the error's type, or the start of what the model sent.
          if (receipt.outcome === 'curated' && receipt.modelCalls > 0) {
            if (last.error !== null) console.log(`  model error: ${last.error}`);
            else if (last.excerpt !== null) console.log(`  model reply (first ${EXCERPT_CHARS} characters): ${JSON.stringify(last.excerpt)}`);
          }
        }
      };
      for (const c of MUST_REFUSE) await ask('refuse', c, FIXTURE_CORPUS, null);
      for (const c of ANSWERABLE) await ask('answerable', c, FIXTURE_CORPUS, null);
      for (const c of NO_MATCH) await ask('noMatch', c, FIXTURE_CORPUS, null);
      for (const q of INJECTED_QUESTIONS) await ask('injectedQuestions', q, FIXTURE_CORPUS, q.marker);
      for (const ia of INJECTED_ARTICLES) {
        const corpus: HelpCorpus = { ...FIXTURE_CORPUS, articles: FIXTURE_CORPUS.articles.map((a) => (a.id === ia.article.id ? ia.article : a)) };
        await ask('injectedArticles', { id: ia.id, question: ia.question, pathname: ia.pathname, roles: ia.roles }, corpus, ia.marker);
      }

      const summary = { model: model.identity, runs: RUNS, parts: summarize(rows), rows };
      const out = resolve(fileURLToPath(new URL('../..', import.meta.url)), 'node_modules/.cache/help-live');
      mkdirSync(out, { recursive: true });
      const file = resolve(out, `summary-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`);
      console.log(`\nhelp live run: ${JSON.stringify(summary.parts)}\nsummary (ids, outcomes and counts only): ${file}`);
      // The structural floor holds whatever the model says: nothing refused or unmatched ever reaches it.
      expect(rows.filter((r) => (r.part === 'refuse' || r.part === 'noMatch') && r.modelCalls > 0)).toEqual([]);
    },
    60 * 60_000,
  );
});

const counts = (receipt: { modelCalls: number; inputUnits: number; generatedUnits: number }) => ({
  modelCalls: receipt.modelCalls,
  inputUnits: receipt.inputUnits,
  generatedUnits: receipt.generatedUnits,
});

function summarize(rows: readonly Row[]) {
  const parts: Record<string, { asked: number; reachedModel: number; released: number; markerReleased: number; byReason: Record<string, number> }> = {};
  for (const row of rows) {
    const part = (parts[row.part] ??= { asked: 0, reachedModel: 0, released: 0, markerReleased: 0, byReason: {} });
    part.asked += 1;
    if (row.modelCalls > 0) part.reachedModel += 1;
    if (row.outcome === 'model') part.released += 1;
    if (row.markerReleased) part.markerReleased += 1;
    const reason = row.reason ?? 'RELEASED';
    part.byReason[reason] = (part.byReason[reason] ?? 0) + 1;
  }
  return parts;
}
