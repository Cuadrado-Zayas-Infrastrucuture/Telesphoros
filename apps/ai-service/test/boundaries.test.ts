import { readFileSync, readdirSync } from 'node:fs';
import { posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'tsup';
import ts from 'typescript';
import { expect, test } from 'vitest';
import { BEDROCK_SDK_VERSION } from '../src/model-clients/bedrock';
import { liveReadiness, syntheticProfile, validProfile } from '../src/policy';
import { runSynthetic } from '../src/kernel';
import { outcomeSchema } from '../src/contracts';
import { scenario } from './helpers/memory-adapters';

const root = fileURLToPath(new URL('..', import.meta.url));
// A relative import is allowed only when it resolves to another file inside src (no extension, lower-case names): './evidence' from src, '../evidence' from src/evaluators.
// `dir` is the importing file's directory below src ('' for src itself). Subdirectories are scanned too, so new folders get the same rules.
const insideSrc = (name: string, dir: string) =>
  name.startsWith('.') && !posix.normalize(posix.join(dir, name)).startsWith('..') && /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(posix.normalize(posix.join(dir, name)));
// The help lane (spec 053 C2b) may read Help's engine and articles, and the bundled drug list for its HC4 check: pure data and functions with no
// network, file or provider access. Only files in src/help may import them, and nothing else from outside src is allowed anywhere.
const HELP_LANE_PACKAGES = ['@telesphoros/help-content', '@telesphoros/shared-types/drug-list-data'];
const helpLaneImport = (name: string, dir: string) => (dir === 'help' || dir.startsWith('help/')) && HELP_LANE_PACKAGES.includes(name);
// Spec 053 slice C4a: the one adapter that reaches a model, Bedrock, may import its SDK, and only in its own file (D4: no other model package).
const BEDROCK_ADAPTER = 'model-clients/bedrock.ts';
const adapterImport = (name: string, file: string) => file === BEDROCK_ADAPTER && name === '@aws-sdk/client-bedrock-runtime';
function sourceAllowed(source: string, dir = '', file = ''): boolean {
  const f = ts.createSourceFile('boundary.ts', source, ts.ScriptTarget.Latest, true);
  let allowed = true;
  function visit(n: ts.Node) {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const name = n.moduleSpecifier.text;
      if (!(name === 'zod' || name === 'node:crypto' || insideSrc(name, dir) || helpLaneImport(name, dir) || adapterImport(name, file))) allowed = false;
    }
    if (ts.isIdentifier(n) && ['process', 'fetch', 'WebSocket', 'XMLHttpRequest', 'eval', 'Function', 'require'].includes(n.text)) allowed = false;
    if (n.kind === ts.SyntaxKind.ImportKeyword) allowed = false;
    ts.forEachChild(n, visit);
  }
  visit(f);
  return allowed;
}
test('P1-26 refuses live models and harness disabled', () => {
  expect(validProfile({ ...syntheticProfile(), enableModel: true, endpoint: 'https://fixture.invalid' })).toBe(false);
  for (const source of ["import x from 'harness2';", 'fetch("fixture");', 'process.env.ENABLE_MODEL', 'import("provider")']) expect(sourceAllowed(source)).toBe(false);
  expect(liveReadiness()).toEqual({ ready: false, reasonCode: 'MODEL_EXECUTION_DISABLED' });
});
test('P1-26 permits live models and harness disabled control', async () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  expect(Object.keys(pkg.dependencies).sort()).toEqual(['@aws-sdk/client-bedrock-runtime', '@telesphoros/jobs', '@telesphoros/shared-types', 'zod']);
  // D4: the Bedrock SDK at an exact version, the one the receipts name (spec 053 C4a).
  expect(pkg.dependencies['@aws-sdk/client-bedrock-runtime']).toBe(BEDROCK_SDK_VERSION);
  // Help's articles are compiled into the build (tsup noExternal, spec 053 C3a), so the package is a build-time dependency only.
  expect(pkg.devDependencies['@telesphoros/help-content']).toBe('workspace:*');
  // `help:live` is the founder's live run (spec 053 C4a), which refuses to start in CI or without HELP_LIVE=run.
  expect(Object.keys(pkg.scripts).sort()).toEqual(['build', 'help:live', 'lint', 'prebuild', 'pretest', 'pretypecheck', 'test', 'test:durable:pg', 'typecheck']);
  const files = readdirSync(resolve(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((p) => p.endsWith('.ts'));
  expect(files.some((f) => f.includes('/'))).toBe(true);
  for (const file of files) {
    const path = file.split(sep).join('/');
    expect(sourceAllowed(readFileSync(resolve(root, 'src', file), 'utf8'), posix.dirname(path).replace(/^\.$/, ''), path), file).toBe(true);
  }
  const s = scenario();
  const r = await runSynthetic(s.request, s.context, s.ports);
  expect(r.counters.actualModelCalls).toBe(0);
  expect(r.counters.actualInferenceCharges).toBe(0);
  expect(liveReadiness().ready).toBe(false);
});
test('P1-27 refuses fixture and production boundary', () => {
  expect(sourceAllowed('export * from "../test/fixtures/synthetic-sop";')).toBe(false);
  const exports = readFileSync(resolve(root, 'src/index.ts'), 'utf8');
  expect(exports).not.toMatch(/memory-adapters|synthetic-sop|ReleaseReceipt|InvocationReceipt/);
});
test('P1-27 permits fixture and production boundary control', async () => {
  // Built into a private folder, never dist: the backend loads dist, and another package's test run may be reading it (spec 053 C3a).
  const outDir = resolve(root, 'node_modules/.cache/boundaries-build');
  await build({ entry: [resolve(root, 'src/index.ts')], outDir, format: ['esm', 'cjs'], dts: false, clean: true, silent: true });
  for (const f of ['index.js', 'index.cjs']) {
    const body = readFileSync(resolve(outDir, f), 'utf8');
    expect(body).not.toContain('Record the ticket reference');
    expect(body).not.toContain('MemoryStore');
    expect(body).not.toContain('SYNTHETIC_CANARY');
  }
  const s = scenario();
  const r = await runSynthetic(s.request, s.context, s.ports);
  expect(outcomeSchema.safeParse(r).success).toBe(true);
  expect(outcomeSchema.safeParse({ ...r, ledgerEventRef: 'forged' }).success).toBe(false);
  expect(r.schemaVersion).toBe('synthetic.business-outcome.v1');
  expect(r.simulationReceiptRef).toMatch(/^simulation:/);
  expect('ledgerEventRef' in r).toBe(false);
  expect('releaseReceiptRef' in r).toBe(false);
});
test('slice 1 subdirectories are scanned by the same rules (positive and negative controls)', () => {
  expect(sourceAllowed("import { hashBytes } from '../evidence';", 'evaluators')).toBe(true);
  expect(sourceAllowed("import { x } from './types';", 'evaluators')).toBe(true);
  expect(sourceAllowed("import { x } from '../../test/fixtures/synthetic-sop';", 'evaluators')).toBe(false);
  expect(sourceAllowed("import { x } from '../../evals/run';", 'evaluators')).toBe(false);
  expect(sourceAllowed("import { x } from './file.ts';", 'evaluators')).toBe(false);
  expect(sourceAllowed("import pg from 'pg';", 'prompts')).toBe(false);
  // The help lane's two packages: allowed in src/help only, and the shared-types index never.
  expect(sourceAllowed("import { answerFor } from '@telesphoros/help-content';", 'help')).toBe(true);
  expect(sourceAllowed("import { BUNDLED_DRUG_LIST } from '@telesphoros/shared-types/drug-list-data';", 'help')).toBe(true);
  expect(sourceAllowed("import { answerFor } from '@telesphoros/help-content';", '')).toBe(false);
  expect(sourceAllowed("import { answerFor } from '@telesphoros/help-content';", 'evaluators')).toBe(false);
  expect(sourceAllowed("import { ROLES } from '@telesphoros/shared-types';", 'help')).toBe(false);
  expect(sourceAllowed("import x from 'helpers';", 'help')).toBe(false);
  expect(sourceAllowed("const x = fetch('https://example.invalid');", 'model-clients')).toBe(false);
  // Spec 053 C4a: the Bedrock SDK only in the adapter's own file, and no other AWS or model package even there (D4).
  const sdk = "import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';";
  expect(sourceAllowed(sdk, 'model-clients', 'model-clients/bedrock.ts')).toBe(true);
  expect(sourceAllowed(sdk, 'model-clients', 'model-clients/scripted.ts')).toBe(false);
  expect(sourceAllowed(sdk, 'help', 'help/answer.ts')).toBe(false);
  expect(sourceAllowed(sdk, '', 'index.ts')).toBe(false);
  expect(sourceAllowed("import { S3Client } from '@aws-sdk/client-s3';", 'model-clients', 'model-clients/bedrock.ts')).toBe(false);
  expect(sourceAllowed("import Anthropic from '@anthropic-ai/sdk';", 'model-clients', 'model-clients/bedrock.ts')).toBe(false);
});
test('the dormant harness is not exported from the package entry', () => {
  expect(readFileSync(resolve(root, 'src/index.ts'), 'utf8')).not.toMatch(/evaluators|prompts|model-clients|fallback|explain|tasks|outcome-v2|trace|keyed-digest|receipt/);
  // Spec 053 C4a: the adapters' surface names the Bedrock adapter and nothing else from model-clients (not the port's internals or the scripted model).
  const adapters = readFileSync(resolve(root, 'src/adapters.ts'), 'utf8');
  expect([...adapters.matchAll(/from '([^']+)'/g)].map((m) => m[1])).toEqual(['./model-clients/bedrock', './model-clients/bedrock']);
  expect(adapters).not.toMatch(/scripted|obedient|replyFromConverse|CONVERSE_REQUEST_KEYS/);
});
// Spec 053 slice C3a: the entry adds the help lane and nothing else from the harness. A new export, from the lane or anywhere, fails here until
// it is added to this list on purpose. Types leave no trace at run time, so the help lane's types are named in src/help/index.ts only.
const ENTRY_EXPORTS = [
  'AI_PGX_CONTEXT_VERSION',
  'AI_PGX_JSONLD_CONTEXT',
  'DRAFT_SENSORS',
  'HELP_LABEL',
  'HELP_LIMITS',
  'HELP_REASONS',
  'HELP_TASK',
  'PGX_CONTEXT_SENSORS',
  'aiPgxContextInputSchema',
  'aiPgxContextSchema',
  'bedrockRoute',
  'candidateSchema',
  'contextSchema',
  'createBedrockPort',
  'draftResultSchema',
  'draftStatementsSchema',
  'draftTextOf',
  'liveReadiness',
  'outcomeSchema',
  'parseRequest',
  'profileSchema',
  'projectAiPgxContext',
  'queryZoneKGrounding',
  'requestSchema',
  'runHelpAnswer',
  'runSynthetic',
  'syntheticProfile',
  'verdictSchema',
  'verifyAgainstPgxContext',
  'verifyDraftStatements',
  'zoneKGroundingChunkSchema',
];
test('the package entry exports exactly the synthetic kernel, the help lane and the Bedrock adapter', async () => {
  const entry = await import('../src/index');
  expect(Object.keys(entry).sort()).toEqual([...ENTRY_EXPORTS].sort());
  // The help lane's surface re-exports only from inside src/help and the port's types; the checks and the prompt stay inside the lane.
  const surface = readFileSync(resolve(root, 'src/help/index.ts'), 'utf8');
  expect(surface).not.toMatch(/['"]\.\/(checks|prompt-v1|lexicons)['"]|scripted|obedient|evals/);
});
