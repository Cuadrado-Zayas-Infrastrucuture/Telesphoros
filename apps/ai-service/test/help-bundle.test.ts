import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'tsup';
import { expect, test } from 'vitest';
import { runHelpAnswer, type HelpQuestion } from '../src/help/answer';
import { scripted } from '../src/model-clients/scripted';
import type { ModelPort } from '../src/model-clients/port';
import type * as Entry from '../src/index';

// Spec 053 slice C3a: the backend loads the help lane from the built package (dist/index.cjs), never from source. Help's articles and engine
// are a source-only package, so the build must carry them: this builds the package as tsup.config.ts does and runs it with no help-content.
const root = fileURLToPath(new URL('..', import.meta.url));
// A private folder, never dist: the backend reads dist, and another package's tests may be reading it while these run.
const outDir = resolve(root, 'node_modules/.cache/help-bundle');
const PATIENT = '/patients/0f8fad5b-d9cb-469f-a165-70867728950e';
const HELD: HelpQuestion = { question: 'what is a held result', pathname: '/workspace', roles: ['reader'] };
const QUESTIONS: readonly HelpQuestion[] = [{ question: 'can my patient take clopidogrel', pathname: PATIENT, roles: ['clinician'] }, HELD, { ...HELD, question: 'zebra' }];
const counting = (): ModelPort & { calls: () => number } => {
  const inner = scripted(() => null);
  let calls = 0;
  return {
    identity: inner.identity,
    complete: (request) => {
      calls++;
      return inner.complete(request);
    },
    calls: () => calls,
  };
};

test('the built package carries Help and answers exactly as the source does, with no call to a model (spec 053 C3a)', async () => {
  await build({ entry: [resolve(root, 'src/index.ts')], outDir, format: ['cjs'], dts: false, clean: true, silent: true });
  const body = readFileSync(resolve(outDir, 'index.cjs'), 'utf8');
  // Compiled in, not required at run time; the drug list stays a dependency, loaded from the built shared-types.
  expect(body).not.toMatch(/require\(["']@telesphoros\/help-content["']\)/);
  expect(body).toMatch(/require\(["']@telesphoros\/shared-types\/drug-list-data["']\)/);
  expect(body).toContain('held-results');

  const built = createRequire(import.meta.url)(resolve(outDir, 'index.cjs')) as typeof Entry;
  for (const question of QUESTIONS) {
    const port = counting();
    const sourcePort = scripted(() => null);
    const fromBuild = await built.runHelpAnswer(question, port);
    expect(fromBuild).toEqual(await runHelpAnswer(question, sourcePort));
    expect(port.calls(), question.question).toBe(0);
  }
  // Every product article is still a draft, so even a good match never reaches a model.
  expect((await built.runHelpAnswer(HELD, counting())).outcome).toMatchObject({ kind: 'curated', reason: 'NO_SIGNED_ARTICLE' });
});
