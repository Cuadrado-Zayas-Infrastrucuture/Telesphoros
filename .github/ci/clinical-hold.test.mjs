// The founder's clinical-hold switch (audit CLIN-13; docs/ai-safety-and-hallucination-controls.md). What keeps model output off today
// is code: liveReadiness() always answers MODEL_EXECUTION_DISABLED and the only model client is the scripted stand-in (apps/ai-service,
// readiness.test.ts and boundaries.test.ts). PGX_CLINICAL_HOLD_LIFTED is read by nothing until a real model client arrives with the
// adapter that turns exactly 'true' into readiness()'s founderFlagSet. These checks keep the two together: code that reads the switch
// anywhere else, or a model client added without updating this file, turns CI red.
// Heuristic, not proof: it sees the switch's name written in source, not a name built at run time.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SWITCH = 'PGX_CLINICAL_HOLD_LIFTED';
/**
 * Where code may read the switch. Spec 053 C4b adds its one reader, with the first code that builds a real model client: the backend builds Help's
 * Bedrock port only when HELP_MODEL is enabled and this reader says the hold is lifted. Its spec holds that only the exact text 'true' counts.
 */
export const READERS = ['apps/backend/src/help/clinical-hold.ts'];
/**
 * Files that name the switch without reading it (spec 053 C4d, founder decision C4d-D1: HELP-ON lifts the hold for the API task with Help's
 * settings). The release check compares a Terraform plan's task settings with the ones help-model.tf writes, and its guards compare the two
 * texts; none of them reads the process environment. READERS stays one file.
 */
export const NAMERS = [
  'infrastructure/terraform/help-model.guard.test.mjs',
  'scripts/staging/release/fence-plan.mjs',
  'scripts/staging/release/help-plan.test.mjs',
];
/**
 * The model clients that exist. A new one is the change that must also add the adapter above (FR-012, spec 003). Spec 053 C4a adds bedrock.ts,
 * Help's first real client, dormant. The founder decided on 2026-12-01 that the clinical hold governs Help's model too, and that the reader arrives
 * in C4b with the first code that builds a client. Until READERS names it, no code outside apps/ai-service may build one (BUILDERS, below).
 */
export const MODEL_CLIENTS = ['bedrock.ts', 'port.ts', 'scripted.ts'];
/** What builds a real model client. While READERS is empty, no code outside apps/ai-service names these. */
export const BUILDERS = ['createBedrockPort'];
const CODE = /\.(ts|tsx|js|jsx|cjs|mjs|py|sh)$/;
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', '.turbo', '.vite']);
const THIS_FILE = '.github/ci/clinical-hold.test.mjs';

/** Code files under the given folders of `root` whose text names the switch, as paths relative to `root`. */
export function readersOf(root, folders = ['apps', 'packages', 'scripts', 'infrastructure', '.github']) {
  return filesNaming(root, [SWITCH], folders);
}

/** Code files outside apps/ai-service that name a client's builder, as paths relative to `root`. */
export function buildersOf(root, folders = ['apps', 'packages', 'scripts', 'infrastructure', '.github']) {
  return filesNaming(root, BUILDERS, folders).filter((p) => !p.startsWith('apps/ai-service/'));
}

function filesNaming(root, names, folders) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (SKIP.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (CODE.test(entry.name) && names.some((name) => readFileSync(path, 'utf8').includes(name))) found.push(relative(root, path));
    }
  };
  for (const folder of folders) walk(join(root, folder));
  return found.filter((p) => p !== THIS_FILE).sort();
}

const ROOTS = [];
after(() => ROOTS.forEach((r) => rmSync(r, { recursive: true, force: true })));

test('no code reads the clinical-hold switch except the reader named here, and only the release check and its guards name it besides', () => {
  assert.deepEqual(readersOf(ROOT), [...READERS, ...NAMERS].sort());
});

test('the files that name the switch only compare text: none reads the process environment', () => {
  for (const namer of NAMERS) assert.doesNotMatch(readFileSync(join(ROOT, namer), 'utf8'), /process\.env|import\.meta\.env|Deno\.env/, namer);
});

test('the one reader turns only the exact text true into a lifted hold, and its spec says so', () => {
  for (const reader of READERS) {
    const text = readFileSync(join(ROOT, reader), 'utf8');
    assert.match(text, /=== 'true'/, reader);
    assert.ok(existsSync(join(ROOT, reader.replace(/\.ts$/, '.spec.ts'))), `${reader} needs its spec`);
  }
});

test('no real model client is built outside apps/ai-service until the clinical-hold reader exists (spec 053 C4a, founder decision 2026-12-01)', () => {
  assert.deepEqual(READERS.length === 0 ? buildersOf(ROOT) : [], []);
});

test('control: a builder named outside apps/ai-service is found, and the adapter itself is not', () => {
  const root = mkdtempSync(join(tmpdir(), 'clinical-hold-builders-'));
  ROOTS.push(root);
  const put = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put('apps/backend/src/help/help.module.ts', "import { createBedrockPort } from '@telesphoros/ai-service';\n");
  put('apps/ai-service/src/model-clients/bedrock.ts', 'export function createBedrockPort() {}\n');
  put('apps/backend/README.md', 'createBedrockPort is documented here.\n');
  assert.deepEqual(buildersOf(root), ['apps/backend/src/help/help.module.ts']);
});

test('the model clients are the port, the scripted stand-in and the dormant Bedrock adapter only', () => {
  const dir = join(ROOT, 'apps/ai-service/src/model-clients');
  assert.deepEqual(readdirSync(dir).sort(), [...MODEL_CLIENTS].sort());
});

test('controls: the scan finds a reader in any code folder and ignores documentation and examples', () => {
  const root = mkdtempSync(join(tmpdir(), 'clinical-hold-'));
  ROOTS.push(root);
  const put = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  put('apps/backend/src/config/env.ts', `const lifted = process.env.${SWITCH} === 'true';\n`);
  put('packages/x/src/a.mjs', `export const name = '${SWITCH}';\n`);
  put('apps/backend/node_modules/dep/index.js', `process.env.${SWITCH}`);
  put('apps/backend/README.md', `${SWITCH} is documented here.\n`);
  put('.env.example', `${SWITCH}=false\n`);
  assert.deepEqual(readersOf(root), ['apps/backend/src/config/env.ts', 'packages/x/src/a.mjs']);
});
