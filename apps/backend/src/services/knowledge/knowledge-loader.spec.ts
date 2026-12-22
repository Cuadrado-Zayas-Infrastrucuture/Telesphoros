import { createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { KnowledgeLoadError, loadKnowledge } from './knowledge-loader';
import {
  cleanupTempDirs,
  copyOf,
  readJson,
  REAL_KNOWLEDGE_DIR,
  reviewedCopyOf,
  signatureBy,
  signerKeysJson,
  SYNTHETIC_DIR,
  tempDir,
  TEST_SIGNER_KEYS,
  TEST_SIGNERS,
  UNLISTED_SIGNER,
  writeJson,
} from '../../../test/helpers/knowledge';
import { parseSignerKeys, type SignerKeys } from './signatures';
import { contentSha256 } from './content-hash';
import type { GuidelineFile } from '@telesphoros/cpic-schema';

afterAll(cleanupTempDirs);

async function problemsOf(directory: string, mode: 'production' | 'non-production' = 'non-production', signerKeys: SignerKeys = TEST_SIGNER_KEYS): Promise<string[]> {
  try {
    await loadKnowledge({ directory, mode, signerKeys });
  } catch (error) {
    if (error instanceof KnowledgeLoadError) return [...error.problems];
    throw error;
  }
  return [];
}

describe('loadKnowledge: the fixtures', () => {
  it('loads the synthetic fixtures outside production', async () => {
    const set = await loadKnowledge({ directory: SYNTHETIC_DIR, mode: 'non-production' });
    expect(set.files).toHaveLength(11);
    expect(set.guidelineCount).toBe(6);
    expect(set.drugs()).toEqual(['drugv', 'drugw', 'drugx', 'drugy']);
    expect(set.gene('GENEA')?.gene).toBe('GENEA');
    expect(set.gene('NOPE')).toBeUndefined();
    expect(set.guidelinesForDrug('drugx').map((g) => g.genes.join('+'))).toEqual(['GENEA', 'GENEC']);
    expect(set.guidelinesForDrug('drugv').map((g) => g.genes.join('+'))).toEqual(['GENEA', 'GENEA+GENEE']);
    expect(set.guidelinesForDrug('nope')).toEqual([]);
    expect(set.containsSynthetic).toBe(true);
    expect(set.allReviewed).toBe(false);
    expect(set.isEmpty).toBe(false);
    expect(set.id).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same id every time, and a different id when any content changes', async () => {
    const first = await loadKnowledge({ directory: SYNTHETIC_DIR, mode: 'non-production' });
    const second = await loadKnowledge({ directory: SYNTHETIC_DIR, mode: 'non-production' });
    expect(second.id).toBe(first.id);

    const copy = await copyOf(SYNTHETIC_DIR);
    const path = join(copy, 'guidelines/drugx-genea.json');
    const file = (await readJson(path)) as GuidelineFile;
    file.recommendations[0]!.recommendationText = 'Changed.';
    await writeJson(path, file);
    expect((await loadKnowledge({ directory: copy, mode: 'non-production' })).id).not.toBe(first.id);
  });
});

describe('loadKnowledge: the schema 1.3 fixtures (spec 033)', () => {
  const IDENTIFIERS_DIR = join(SYNTHETIC_DIR, '../synthetic-identifiers');

  it('loads outside production with every identifier and origin as written', async () => {
    const set = await loadKnowledge({ directory: IDENTIFIERS_DIR, mode: 'non-production' });
    expect(set.files).toHaveLength(5);
    expect(set.drugs()).toEqual(['drugq', 'drugz']);
    expect(set.gene('GENEA')).toMatchObject({ schemaVersion: '1.3', hgncId: 'syn-hgnc-genea', origin: 'pharmvar', pharmvarVersion: 'syn-pharmvar-1.0' });
    expect(set.guidelinesForDrug('drugq')[0]).toMatchObject({ rxcui: 'syn-rxcui-drugq' });
    expect(set.guidelinesForDrug('drugq')[0]!.recommendations.map((row) => row.origin)).toEqual(['cpic', 'pharmgkb', 'pharmvar']);
  });

  it('is refused in production like every synthetic set', async () => {
    const problems = await problemsOf(IDENTIFIERS_DIR, 'production');
    expect(problems.filter((p) => p.includes('synthetic test content is not allowed in production'))).toHaveLength(5);
  });

  it('differs from the structured set only by the schema 1.3 fields and the provenance label', async () => {
    const strip = (file: Record<string, unknown>) => {
      const { schemaVersion: _v, hgncId: _h, origin: _o, pharmvarVersion: _p, rxcui: _r, provenance: _s, ...rest } = file;
      void [_v, _h, _o, _p, _r, _s];
      if (Array.isArray(rest.recommendations)) rest.recommendations = rest.recommendations.map(({ origin: _c, ...row }: Record<string, unknown>) => (void _c, row));
      return rest;
    };
    for (const path of ['phenotypes/genea.json', 'phenotypes/geneb.json', 'guidelines/drugq-genea.json', 'guidelines/drugz-genea.json', 'guidelines/drugz-genea-geneb.json']) {
      const ours = (await readJson(join(IDENTIFIERS_DIR, path))) as unknown as Record<string, unknown>;
      const theirs = (await readJson(join(SYNTHETIC_DIR, '../synthetic-structured', path))) as unknown as Record<string, unknown>;
      expect({ path, file: strip(ours) }).toEqual({ path, file: strip(theirs) });
    }
  });
});

describe('loadKnowledge: production rules', () => {
  it('refuses every synthetic and unreviewed file, naming each one', async () => {
    const problems = await problemsOf(SYNTHETIC_DIR, 'production');
    expect(problems.filter((p) => p.includes('synthetic test content is not allowed in production'))).toHaveLength(11);
    expect(problems.filter((p) => p.includes('unreviewed content is not allowed in production'))).toHaveLength(11);
  });

  it('fails closed when the mode is missing or misspelled', async () => {
    for (const mode of [undefined, 'prod', 'Non-Production', '']) {
      // Called directly (not through problemsOf) so `undefined` is not replaced by a default.
      const outcome = await loadKnowledge({ directory: SYNTHETIC_DIR, mode: mode as never }).then(
        () => 'loaded',
        (error: unknown) => (error instanceof KnowledgeLoadError ? 'refused' : 'crashed'),
      );
      expect(`${String(mode)} -> ${outcome}`).toMatch(/-> refused$/);
    }
  });

  it('accepts properly signed-off, non-synthetic content', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const set = await loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    expect(set.mode).toBe('production');
    expect(set.allReviewed).toBe(true);
    expect(set.containsSynthetic).toBe(false);
  });

  it('refuses a reviewed real file that leaves its license or redistribution "unknown", in every mode', async () => {
    for (const field of ['license', 'redistribution'] as const) {
      const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
        if (file.id === 'drugx-genea') file.provenance[field] = 'unknown';
      });
      for (const mode of ['production', 'non-production'] as const) {
        const problems = await problemsOf(dir, mode);
        expect(`${field}/${mode}: ${problems.join('\n')}`).toContain(`drugx-genea.json: provenance.${field}:`);
        expect(problems.filter((p) => p.includes(`provenance.${field}:`))).toHaveLength(1); // only the edited file
      }
    }
  });

  it('accepts a reviewed real file that states its license, whatever the license is', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      file.provenance.license = 'cc-by-sa-4.0';
      file.provenance.redistribution = 'restricted';
    });
    await expect(loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS })).resolves.toBeDefined();
  });

  it('rejects a reviewed file whose content was edited after the sign-off, in every mode', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const path = join(dir, 'guidelines/drugx-genea.json');
    const file = (await readJson(path)) as GuidelineFile;
    file.recommendations[0]!.recommendationText = 'Edited after review.';
    await writeJson(path, file);
    for (const mode of ['production', 'non-production'] as const) {
      const problems = await problemsOf(dir, mode);
      expect(`${mode}: ${problems.join('\n')}`).toContain('drugx-genea.json: the content changed after it was reviewed');
    }
  });

  it('does not treat reformatting as a change: key order and whitespace are not content', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const path = join(dir, 'guidelines/drugx-genea.json');
    const file = (await readJson(path)) as unknown as Record<string, unknown>;
    const reversed = Object.fromEntries(Object.entries(file).reverse());
    await writeFile(path, JSON.stringify(reversed));
    await expect(loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS })).resolves.toBeDefined();
  });

  it('the sign-off hash the helper writes is exactly the content hash the loader checks', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const path = join(dir, 'phenotypes/genea.json');
    const file = await readJson(path);
    expect(file.review.status).toBe('reviewed');
    expect(file.review.status === 'reviewed' && file.review.contentSha256).toBe(contentSha256(file));
  });

  it('never accepts synthetic content as reviewed', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    const path = join(dir, 'phenotypes/gened.json');
    const file = await readJson(path);
    file.review = { status: 'reviewed', reviewedBy: 'X', reviewedAt: '2026-02-01', contentSha256: contentSha256(file) };
    await writeJson(path, file);
    expect((await problemsOf(dir)).join('\n')).toContain('synthetic content can never be marked reviewed');
  });

  it('refuses signed-off schema 1.2 content in production, naming each file, and still reads it outside production (spec 033 K2-4)', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { schema: '1.2' });
    // A 1.2 file cannot sign a gap as not covered, so the two incomplete fixture tables are also refused for coverage.
    const problems = (await problemsOf(dir, 'production')).filter((p) => !p.includes('has no cell'));
    expect(problems).toHaveLength(11);
    expect(problems.every((p) => p.endsWith(': schema 1.2 states no origin; production needs schema 1.3 with a stated origin.'))).toBe(true);
    expect(await problemsOf(dir, 'non-production')).toEqual([]);
  });

  it('refuses a reviewed real file with an "unknown" origin, in every mode (spec 033 K2-3)', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.kind === 'guideline' && file.id === 'drugx-genea') file.recommendations[0]!.origin = 'unknown';
      if (file.kind === 'gene-phenotype-map' && file.id === 'gened') file.origin = 'unknown';
    });
    for (const mode of ['production', 'non-production'] as const) {
      const problems = await problemsOf(dir, mode);
      expect({ mode, problems }).toEqual({
        mode,
        problems: [
          'guidelines/drugx-genea.json: recommendations.0.origin: A reviewed file must state the origin of its content (not "unknown").',

          'phenotypes/gened.json: origin: A reviewed file must state the origin of its content (not "unknown").',
        ],
      });
    }
  });

  it.each(['dpwg', 'fda'] as const)('refuses signed-off content of origin %s in production, naming each file once, and loads it outside production', async (origin) => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.id !== 'drugx-genea' && file.id !== 'gened') return;
      file.schemaVersion = '1.4';
      if (file.kind === 'guideline') for (const row of file.recommendations) row.origin = origin;
      else file.origin = origin;
    });
    expect(await problemsOf(dir, 'production')).toEqual([
      `guidelines/drugx-genea.json: content of origin "${origin}" is not approved for production.`,
      `phenotypes/gened.json: content of origin "${origin}" is not approved for production.`,
    ]);
    const set = await loadKnowledge({ directory: dir, mode: 'non-production' });
    expect(set.gene('GENED')?.origin).toBe(origin);
  });

  it('refuses a guideline in production when only one of its cells has an origin that is not approved', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.kind !== 'guideline' || file.id !== 'drugx-genea') return;
      file.schemaVersion = '1.4';
      file.recommendations.at(-1)!.origin = 'dpwg';
    });
    expect(await problemsOf(dir, 'production')).toEqual(['guidelines/drugx-genea.json: content of origin "dpwg" is not approved for production.']);
  });

  it.each(['cpic', 'pharmgkb', 'pharmvar'] as const)('loads signed-off content of origin %s in production', async (origin) => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.kind === 'guideline') for (const row of file.recommendations) row.origin = origin;
      else file.origin = origin;
    });
    expect(await problemsOf(dir, 'production')).toEqual([]);
  });

  it('the knowledge directory that ships always loads under the production rules', async () => {
    // If someone commits unreviewed, edited or synthetic content under knowledge/cpic, this fails the build. Its signatures are checked
    // wherever the signer keys are configured (below).
    expect(await shippedKnowledgeProblems(REAL_KNOWLEDGE_DIR, process.env.KNOWLEDGE_SIGNER_KEYS)).toEqual([]);
  });
});

const NO_KEYS = ': no signer keys are configured (KNOWLEDGE_SIGNER_KEYS), so its signatures cannot be checked.';

/**
 * What the knowledge directory that ships must pass. With the signers' public keys (KNOWLEDGE_SIGNER_KEYS), every production rule. Without
 * them, as in CI, which holds no keys, every production rule but the signatures: the one problem allowed is that a signed file's signatures
 * cannot be checked. They are checked wherever the keys are configured, and by `knowledge:verify --production` before a release.
 */
async function shippedKnowledgeProblems(directory: string, keysJson: string | undefined): Promise<string[]> {
  const keys = parseSignerKeys(keysJson);
  const problems = await problemsOf(directory, 'production', keys);
  return keys.size > 0 ? problems : problems.filter((problem) => !problem.endsWith(NO_KEYS));
}

describe('the check of the knowledge directory that ships, with and without signer keys', () => {
  it('passes a signed real directory without the keys, and with them; without them, the loader alone refuses it', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const withoutKeys = await problemsOf(dir, 'production', new Map());
    expect(withoutKeys.length).toBeGreaterThan(0);
    expect(withoutKeys.every((problem) => problem.endsWith(NO_KEYS))).toBe(true);
    expect(await shippedKnowledgeProblems(dir, undefined)).toEqual([]);
    expect(await shippedKnowledgeProblems(dir, '')).toEqual([]);
    expect(await shippedKnowledgeProblems(dir, signerKeysJson())).toEqual([]);
  });

  it.each<[string, () => Promise<string>, string | undefined]>([
    ['an unreviewed, synthetic directory, without keys', () => copyOf(SYNTHETIC_DIR), undefined],
    [
      'a signed file changed after it was signed, without keys',
      async () => {
        const dir = await reviewedCopyOf(SYNTHETIC_DIR);
        const path = join(dir, 'guidelines/drugx-genea.json');
        const file = (await readJson(path)) as GuidelineFile;
        file.recommendations[0]!.recommendationText = `${file.recommendations[0]!.recommendationText} (changed)`;
        await writeJson(path, file);
        return dir;
      },
      undefined,
    ],
    [
      'a directory signed by a key the configured keys do not hold',
      () => reviewedCopyOf(SYNTHETIC_DIR, undefined, { signers: [TEST_SIGNERS[0]!, UNLISTED_SIGNER] }),
      signerKeysJson(),
    ],
    ['a directory signed by both signers, checked against other keys', () => reviewedCopyOf(SYNTHETIC_DIR), signerKeysJson([UNLISTED_SIGNER])],
  ])('refuses %s', async (_name, make, keys) => {
    expect((await shippedKnowledgeProblems(await make(), keys)).length).toBeGreaterThan(0);
  });
});

describe('loadKnowledge: unrecognised things are errors, never skipped', () => {
  it.each([
    ['a stray file at the top', async (dir: string) => writeFile(join(dir, 'notes.txt'), 'x'), 'notes.txt: unexpected entry'],
    ['a misspelled folder', async (dir: string) => mkdir(join(dir, 'guidlines')), 'guidlines: unexpected entry'],
    ['a non-JSON file in a folder', async (dir: string) => writeFile(join(dir, 'guidelines/readme.txt'), 'x'), 'guidelines/readme.txt: only plain .json files'],
    ['a nested folder', async (dir: string) => mkdir(join(dir, 'guidelines/old')), 'guidelines/old: only plain .json files'],
    ['a JSON file in the reserved folder', async (dir: string) => writeFile(join(dir, 'gene-drug-pairs/x.json'), '{}'), 'reserved'],
    ['invalid JSON', async (dir: string) => writeFile(join(dir, 'guidelines/broken.json'), '{ nope'), 'broken.json: not valid JSON'],
  ])('%s', async (_name, change, expected) => {
    const dir = await copyOf(SYNTHETIC_DIR);
    await mkdir(join(dir, 'gene-drug-pairs'), { recursive: true });
    await change(dir);
    expect((await problemsOf(dir)).join('\n')).toContain(expected);
  });

  it('a symbolic link', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    await symlink(join(dir, 'guidelines/drugx-genea.json'), join(dir, 'guidelines/linked.json'));
    expect((await problemsOf(dir)).join('\n')).toContain('guidelines/linked.json: only plain .json files');
  });

  it('a file in the wrong folder, a file name that is not its id, and an oversized file', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    await writeJson(join(dir, 'phenotypes/drugx-genea.json'), await readJson(join(dir, 'guidelines/drugx-genea.json')));
    await writeJson(join(dir, 'guidelines/renamed.json'), await readJson(join(dir, 'guidelines/drugy-geneb.json')));
    await writeFile(join(dir, 'guidelines/big.json'), ' '.repeat(1024 * 1024 + 1));
    const text = (await problemsOf(dir)).join('\n');
    expect(text).toContain('a guideline file does not belong in this folder');
    expect(text).toContain('guidelines/renamed.json: the file name must match its id');
    expect(text).toContain('guidelines/big.json: larger than');
  });

  it('a directory that does not exist', async () => {
    expect((await problemsOf(join(await tempDir(), 'missing'))).join('\n')).toContain('cannot be read');
  });

  it('reports a schema violation with the file and field, and no file content', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    const path = join(dir, 'guidelines/drugx-genea.json');
    const file = (await readJson(path)) as GuidelineFile;
    (file.recommendations[0] as { strength: string }).strength = 'SECRET-LOOKING-VALUE';
    await writeJson(path, file);
    const text = (await problemsOf(dir)).join('\n');
    expect(text).toContain('guidelines/drugx-genea.json: recommendations.0.strength');
    expect(text).not.toContain('SECRET-LOOKING-VALUE');
  });
});

describe('loadKnowledge: cross-file consistency', () => {
  it('rejects duplicate ids, a second map for one gene, and a second guideline for one drug and gene', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    const map = await readJson(join(dir, 'phenotypes/genea.json'));
    await writeJson(join(dir, 'phenotypes/genea2.json'), { ...map, id: 'genea2' });
    const guideline = (await readJson(join(dir, 'guidelines/drugx-genea.json'))) as GuidelineFile;
    await writeJson(join(dir, 'guidelines/drugx-genea-again.json'), { ...guideline, id: 'drugx-genea-again' });
    await writeJson(join(dir, 'guidelines/drugy-geneb-dup.json'), { ...(await readJson(join(dir, 'guidelines/drugy-geneb.json'))), id: 'drugx-genea' });
    const text = (await problemsOf(dir)).join('\n');
    expect(text).toContain('gene GENEA already has a phenotype map');
    expect(text).toContain('there is already a guideline for drugx and GENEA');
    expect(text).toContain('id "drugx-genea" is used by another file');
  });

  it('rejects a guideline for a gene with no map, and a phenotype the map does not define', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    const guideline = (await readJson(join(dir, 'guidelines/drugy-geneb.json'))) as GuidelineFile;
    const rowsFor = (gene: string) => guideline.recommendations.map((row) => ({ ...row, when: { [gene]: Object.values(row.when)[0]! } }));
    await writeJson(join(dir, 'guidelines/drugq-genez.json'), { ...guideline, id: 'drugq-genez', drug: 'drugq', genes: ['GENEZ'], recommendations: rowsFor('GENEZ') });
    const other = (await readJson(join(dir, 'guidelines/drugx-genea.json'))) as GuidelineFile;
    other.recommendations[0]!.when = { GENEA: 'Synthetic Ultra' };
    await writeJson(join(dir, 'guidelines/drugx-genea.json'), other);
    const text = (await problemsOf(dir)).join('\n');
    expect(text).toContain('no phenotype map exists for gene GENEZ');
    expect(text).toContain('phenotype "Synthetic Ultra" is not one of the phenotypes defined for GENEA');
  });

  it('a combined table must be read against a phenotype defined for EACH of its genes', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    const path = join(dir, 'guidelines/drugv-genea-genee.json');
    const combined = (await readJson(path)) as GuidelineFile;
    combined.recommendations[0]!.when = { GENEA: 'Synthetic Normal', GENEE: 'Synthetic Ultra' };
    await writeJson(path, combined);
    expect((await problemsOf(dir)).join('\n')).toContain('phenotype "Synthetic Ultra" is not one of the phenotypes defined for GENEE');
  });

  it('reports every problem together, not only the first', async () => {
    const dir = await copyOf(SYNTHETIC_DIR);
    await writeFile(join(dir, 'notes.txt'), 'x');
    await writeFile(join(dir, 'guidelines/broken.json'), '{');
    expect((await problemsOf(dir)).length).toBeGreaterThanOrEqual(2);
  });
});

describe('loadKnowledge: an empty knowledge directory', () => {
  it('loads as an empty set, in production too, so the system can say "no guideline loaded"', async () => {
    const dir = await tempDir();
    await mkdir(join(dir, 'guidelines'));
    await writeFile(join(dir, 'guidelines/.gitkeep'), '');
    const set = await loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    expect(set.isEmpty).toBe(true);
    expect(set.drugs()).toEqual([]);
  });
});

describe('loadKnowledge: a combined table replacing narrower ones (supersedes)', () => {
  const variant = async (change: (dir: string, combined: GuidelineFile) => Promise<void> | void) => {
    const dir = await copyOf(SYNTHETIC_DIR);
    const path = join(dir, 'guidelines/drugv-genea-genee.json');
    const combined = (await readJson(path)) as GuidelineFile;
    await change(dir, combined);
    await writeJson(path, combined);
    return (await problemsOf(dir)).join('\n');
  };
  const extra = async (dir: string, id: string, fields: Partial<GuidelineFile>) => {
    const template = (await readJson(join(dir, 'guidelines/drugv-genea.json'))) as GuidelineFile;
    await writeJson(join(dir, `guidelines/${id}.json`), { ...template, id, ...fields });
  };

  it('is accepted as shipped in the fixtures', async () => {
    expect(await problemsOf(SYNTHETIC_DIR)).toEqual([]);
  });

  it('refuses to supersede something that is not loaded', async () => {
    expect(await variant((_dir, c) => void (c.supersedes = ['drugv-nothing']))).toContain('supersedes "drugv-nothing", which is not a loaded guideline');
  });

  it('refuses to supersede a guideline for a different drug', async () => {
    expect(await variant((_dir, c) => void (c.supersedes = ['drugw-genea']))).toContain('which is for a different drug');
  });

  it('refuses to supersede a guideline whose genes are not a smaller subset', async () => {
    const text = await variant(async (dir, c) => {
      await extra(dir, 'drugv-geneb', {
        genes: ['GENEB'],
        recommendations: [{ ...((await readJson(join(dir, 'guidelines/drugy-geneb.json'))) as GuidelineFile).recommendations[0]!, when: { GENEB: 'Synthetic Low' } }],
      });
      c.supersedes = ['drugv-geneb'];
    });
    expect(text).toContain('whose genes are not a smaller subset');
  });

  it('refuses a chain: a superseded guideline may not itself supersede others', async () => {
    const text = await variant(async (dir) => {
      const row = {
        ...((await readJson(join(dir, 'guidelines/drugv-genea-genee.json'))) as GuidelineFile).recommendations[0]!,
        when: { GENEA: 'Synthetic Normal', GENEC: 'Synthetic Alpha', GENEE: 'Synthetic Fast' },
      };
      await extra(dir, 'drugv-three-genes', { genes: ['GENEA', 'GENEC', 'GENEE'], supersedes: ['drugv-genea-genee'], recommendations: [row] });
    });
    expect(text).toContain('which itself supersedes others (chains are not allowed)');
  });

  it('refuses a guideline that two different tables both claim to replace', async () => {
    const text = await variant(async (dir) => {
      const row = {
        ...((await readJson(join(dir, 'guidelines/drugv-genea-genee.json'))) as GuidelineFile).recommendations[0]!,
        when: { GENEA: 'Synthetic Normal', GENEC: 'Synthetic Alpha' },
      };
      await extra(dir, 'drugv-genea-genec', { genes: ['GENEA', 'GENEC'], supersedes: ['drugv-genea'], recommendations: [row] });
    });
    expect(text).toContain('is already superseded by');
  });

  it('two tables for the same drug and the same genes are refused whatever order the genes are listed in', async () => {
    const text = await variant(async (dir) => {
      const combined = (await readJson(join(dir, 'guidelines/drugv-genea-genee.json'))) as GuidelineFile;
      await writeJson(join(dir, 'guidelines/drugv-reordered.json'), { ...combined, id: 'drugv-reordered', genes: ['GENEE', 'GENEA'], supersedes: [] });
    });
    expect(text).toContain('there is already a guideline for drugv and GENEE + GENEA');
  });
});

describe('loadKnowledge: two signers sign real content, under the production rules (audit CLIN-01)', () => {
  const [a, b] = TEST_SIGNERS as [(typeof TEST_SIGNERS)[number], (typeof TEST_SIGNERS)[number]];
  const path = 'guidelines/drugx-genea.json';
  const only = (problems: string[]) => problems.filter((p) => p.startsWith(path));

  it('loads a file signed by two configured signers, and records who signed it', async () => {
    const set = await loadKnowledge({ directory: await reviewedCopyOf(SYNTHETIC_DIR), mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    expect(set.files.find((f) => f.id === 'drugx-genea')?.signedBy).toEqual(['test-signer-a', 'test-signer-b']);
  });

  it('refuses an edited cell whose hash and reviewer were rewritten: the signatures were made over the old content', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const file = (await readJson(join(dir, path))) as GuidelineFile;
    file.recommendations[0]!.recommendationText = 'Edited after the sign-off.';
    if (file.review.status === 'reviewed') file.review = { ...file.review, reviewedBy: 'Anyone At All', contentSha256: contentSha256(file) };
    await writeJson(join(dir, path), file);
    expect(only(await problemsOf(dir, 'production'))).toEqual([
      `${path}: the signature by "test-signer-a" does not match this file's content.`,
      `${path}: the signature by "test-signer-b" does not match this file's content.`,
    ]);
  });

  it('refuses a not-covered marker edited after the sign-off: what is signed as not covered is part of the signed content', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const gapPath = 'guidelines/drugy-geneb.json';
    const file = (await readJson(join(dir, gapPath))) as GuidelineFile;
    file.notCovered![0]!.note = 'Changed after the sign-off.';
    if (file.review.status === 'reviewed') file.review = { ...file.review, contentSha256: contentSha256(file) };
    await writeJson(join(dir, gapPath), file);
    expect((await problemsOf(dir, 'production')).filter((p) => p.startsWith(gapPath))).toEqual([
      `${gapPath}: the signature by "test-signer-a" does not match this file's content.`,
      `${gapPath}: the signature by "test-signer-b" does not match this file's content.`,
    ]);
  });

  it('refuses one signer, the same signer twice, and a signer that is not configured', async () => {
    const once = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { signers: [a] });
    expect(only(await problemsOf(once, 'production'))).toEqual([`${path}: needs valid signatures from 2 distinct signers; has 1.`]);
    const twice = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { signers: [a, a] });
    expect(only(await problemsOf(twice, 'production'))).toEqual([`${path}: "test-signer-a" signed more than once.`]);
    const stranger = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { signers: [a, UNLISTED_SIGNER] });
    expect(only(await problemsOf(stranger, 'production'))).toEqual([`${path}: "test-signer-x" is not a configured signer.`]);
  });

  it('refuses two key ids that hold one key, even in a trust list that was never parsed: one key is one signer', async () => {
    // The trust list is built by hand, as a direct caller could, so the check cannot live in the parser alone.
    const alias = { ...a, keyId: b.keyId };
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { signers: [a, alias] });
    const sameObject: SignerKeys = new Map([
      [a.keyId, a.publicKey],
      [b.keyId, a.publicKey],
    ]);
    const sameKeyOtherObject: SignerKeys = new Map([
      [a.keyId, a.publicKey],
      [b.keyId, createPublicKey(a.privateKey)],
    ]);
    for (const keys of [sameObject, sameKeyOtherObject]) {
      expect(only(await problemsOf(dir, 'production', keys))).toEqual([`${path}: "test-signer-a" and "test-signer-b" hold the same key, so they count as one signer.`]);
    }
    // Control: the same two signatures under two different keys fail for the ordinary reason, not this one.
    expect(only(await problemsOf(dir, 'production'))).toEqual([`${path}: the signature by "test-signer-b" does not match this file's content.`]);
  });

  it("refuses a signature moved from another file: it signs that file's id", async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR);
    const file = await readJson(join(dir, path));
    if (file.review.status === 'reviewed') file.review.signatures = [signatureBy(a, 'drugw-genea', file.review.contentSha256), signatureBy(b, file.id, file.review.contentSha256)];
    await writeJson(join(dir, path), file);
    expect(only(await problemsOf(dir, 'production'))).toEqual([`${path}: the signature by "test-signer-a" does not match this file's content.`]);
  });

  it('refuses every signed real file when no signer keys are configured', async () => {
    const problems = await problemsOf(await reviewedCopyOf(SYNTHETIC_DIR), 'production', new Map());
    expect(problems).toHaveLength(11);
    expect(problems.every((p) => p.endsWith('no signer keys are configured (KNOWLEDGE_SIGNER_KEYS), so its signatures cannot be checked.'))).toBe(true);
  });

  it('control: outside production signatures are not required, and none are recorded as checked', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { signers: [] });
    expect(await problemsOf(dir, 'non-production', new Map())).toEqual([]);
    const set = await loadKnowledge({ directory: await reviewedCopyOf(SYNTHETIC_DIR), mode: 'non-production' });
    expect(set.files.every((f) => f.signedBy === undefined)).toBe(true);
  });
});

describe('loadKnowledge: every combination has a cell or is signed as not covered, in production (audit DATA-01)', () => {
  // The synthetic fixtures leave two gaps: drugy-geneb has no cell for GENEB "Synthetic High", and drugv-genea-genee none for Poor + Slow.
  it('refuses a guideline that leaves a phenotype or a combination out, naming each gap', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, undefined, { coverage: 'as-written' });
    expect(await problemsOf(dir, 'production')).toEqual([
      'guidelines/drugv-genea-genee.json: has no cell for GENEA "Synthetic Poor" + GENEE "Synthetic Slow". Add the cell, or sign the combination under notCovered.',
      'guidelines/drugy-geneb.json: has no cell for GENEB "Synthetic High". Add the cell, or sign the combination under notCovered.',
    ]);
  });

  it('refuses a release that is its predecessor minus one cell: a source that drops cells is not loaded', async () => {
    const complete = await reviewedCopyOf(SYNTHETIC_DIR);
    await expect(loadKnowledge({ directory: complete, mode: 'production', signerKeys: TEST_SIGNER_KEYS })).resolves.toBeDefined();
    const dropped = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.kind === 'guideline' && file.id === 'drugx-genea') file.recommendations = file.recommendations.filter((row) => row.when.GENEA !== 'Synthetic Poor');
    });
    expect(await problemsOf(dropped, 'production')).toEqual([
      'guidelines/drugx-genea.json: has no cell for GENEA "Synthetic Poor". Add the cell, or sign the combination under notCovered.',
    ]);
  });

  it('counts the rest when a table has many gaps, and lists only the first few', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.kind === 'guideline' && file.id === 'drugv-genea-genee') {
        file.recommendations = file.recommendations.slice(0, 1);
        delete file.notCovered;
      }
    });
    const problems = (await problemsOf(dir, 'production')).filter((p) => p.startsWith('guidelines/drugv-genea-genee.json'));
    expect(problems).toHaveLength(4);
    expect(problems[3]).toBe('guidelines/drugv-genea-genee.json: and 2 more combinations with no cell.');
  });

  it('accepts the gaps once they are signed as not covered', async () => {
    const set = await loadKnowledge({ directory: await reviewedCopyOf(SYNTHETIC_DIR), mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    expect(set.guidelinesForDrug('drugy')[0]!.notCovered).toEqual([{ when: { GENEB: 'Synthetic High' }, note: expect.any(String) }]);
  });

  it('control: outside production the same gaps load, and are held when evaluated', async () => {
    expect(await problemsOf(await reviewedCopyOf(SYNTHETIC_DIR, undefined, { coverage: 'as-written' }), 'non-production')).toEqual([]);
    expect(await problemsOf(SYNTHETIC_DIR, 'non-production')).toEqual([]);
  });

  it('refuses a marker that names a phenotype the gene map does not define, in every mode', async () => {
    const dir = await reviewedCopyOf(SYNTHETIC_DIR, (file) => {
      if (file.kind === 'guideline' && file.id === 'drugy-geneb') file.notCovered = [{ when: { GENEB: 'Synthetic Unknown' }, note: 'Typo.' }];
    });
    for (const mode of ['production', 'non-production'] as const) {
      expect(`${mode}: ${(await problemsOf(dir, mode)).join('\n')}`).toContain(
        'guidelines/drugy-geneb.json: phenotype "Synthetic Unknown" is not one of the phenotypes defined for GENEB.',
      );
    }
  });
});

describe('loadKnowledge: one identifier names one drug or one gene (spec 039 IK-1, IK-2)', () => {
  const CONFLICTS_DIR = join(SYNTHETIC_DIR, '../identifier-conflicts');
  // The answers were written by hand before the rules (spec 039 T2). The list is written out, not read from the folder, so a folder that
  // goes missing fails here instead of running nothing.
  const expected = JSON.parse(readFileSync(join(CONFLICTS_DIR, 'expected.json'), 'utf8')) as Record<string, string[]>;
  const CASES = ['one-drug-two-ids', 'two-drugs-one-id', 'two-genes-one-id', 'half-identified-drug'] as const;

  it('has a written answer for every case and for the control, which has no problem', () => {
    expect(Object.keys(expected).sort()).toEqual([...CASES, 'control'].sort());
    expect(expected.control).toEqual([]);
    for (const name of CASES) expect({ name, count: expected[name]!.length }).toEqual({ name, count: 1 });
  });

  it.each(CASES)('refuses %s outside production, naming both files and nothing else', async (name) => {
    expect(await problemsOf(join(CONFLICTS_DIR, name))).toEqual(expected[name]);
  });

  it.each(CASES)('refuses %s under the production rules too, beside the refusals of synthetic content', async (name) => {
    const problems = await problemsOf(join(CONFLICTS_DIR, name), 'production');
    expect(problems).toEqual(expect.arrayContaining(expected[name]!));
    expect(problems.filter((p) => p.includes('synthetic test content is not allowed in production')).length).toBeGreaterThan(0);
  });

  it('loads the control: one drug in two files with one RxNorm id, a 1.3 guideline over a 1.2 gene map, and a drug whose only file is 1.2', async () => {
    const set = await loadKnowledge({ directory: join(CONFLICTS_DIR, 'control'), mode: 'non-production' });
    expect(set.drugs()).toEqual(['drugq', 'drugs', 'drugt']);
    expect(set.guidelinesForDrug('drugq').map((g) => g.rxcui)).toEqual(['syn-rxcui-drugq', 'syn-rxcui-drugq']);
    expect(set.gene('GENEC')?.schemaVersion).toBe('1.2');
    expect(set.guidelinesForDrug('drugt').map((g) => g.schemaVersion)).toEqual(['1.2']);
  });

  it('names a drug and the files in each problem, never an identifier or any other content (IK-8)', async () => {
    for (const name of CASES) {
      const problems = await problemsOf(join(CONFLICTS_DIR, name));
      expect({ name, refused: problems.length > 0 }).toEqual({ name, refused: true });
      for (const problem of problems) {
        expect({ name, problem }).toEqual({ name, problem: expect.not.stringMatching(/syn-rxcui|syn-hgnc|Synthetic|\d{3,}/) });
      }
    }
  });

  it('gives each drug and each gene of a signed test copy its own real-form id, the same one every time (IK-7)', async () => {
    const ids = async () => {
      const set = await loadKnowledge({ directory: await reviewedCopyOf(SYNTHETIC_DIR), mode: 'production', signerKeys: TEST_SIGNER_KEYS });
      const drugs = Object.fromEntries(set.drugs().map((drug) => [drug, [...new Set(set.guidelinesForDrug(drug).map((g) => g.rxcui))]]));
      const genes = Object.fromEntries(set.allGeneMaps().map((map) => [map.gene, map.hgncId]));
      return { drugs, genes };
    };
    const first = await ids();
    expect(Object.keys(first.drugs).length).toBeGreaterThan(1);
    expect(Object.keys(first.genes).length).toBeGreaterThan(1);
    for (const [drug, rxcuis] of Object.entries(first.drugs)) expect({ drug, rxcuis }).toEqual({ drug, rxcuis: [expect.stringMatching(/^99[0-9]{10}$/)] });
    for (const [gene, hgncId] of Object.entries(first.genes)) expect({ gene, hgncId }).toEqual({ gene, hgncId: expect.stringMatching(/^HGNC:9[0-9]{6}$/) });
    expect(new Set(Object.values(first.drugs).flat()).size).toBe(Object.keys(first.drugs).length);
    expect(new Set(Object.values(first.genes)).size).toBe(Object.keys(first.genes).length);
    expect(await ids()).toEqual(first);
  });
});

describe('loadKnowledge: schema 1.4 context-scoped guidelines and production signatures (spec 054)', () => {
  const [a, b] = TEST_SIGNERS as [(typeof TEST_SIGNERS)[number], (typeof TEST_SIGNERS)[number]];
  const provenance = {
    source: 'CPIC Synthetic Test',
    sourceUrl: 'https://example.invalid/cpic',
    retrievedAt: '2026-11-30',
    sourceVersion: 'v1.61.0-test',
    license: 'cc0-1.0' as const,
    redistribution: 'allowed' as const,
  };

  async function buildSchema14Dir(options: { includeContextFreeMix?: boolean } = {}): Promise<string> {
    const dir = await tempDir();
    await mkdir(join(dir, 'phenotypes'));
    await mkdir(join(dir, 'guidelines'));
    await mkdir(join(dir, 'gene-drug-pairs'));

    const sign = <T extends Record<string, unknown>>(file: T) => {
      const unsigned = { ...file, review: { status: 'unreviewed' as const } };
      const hash = contentSha256(unsigned as unknown as GuidelineFile);
      return {
        ...file,
        review: {
          status: 'reviewed' as const,
          reviewedBy: 'Test Pharmacist',
          reviewedAt: '2026-11-30',
          contentSha256: hash,
          signatures: [signatureBy(a, String(file.id), hash), signatureBy(b, String(file.id), hash)],
        },
      };
    };

    await writeJson(
      join(dir, 'phenotypes/genex.json'),
      sign({
        schemaVersion: '1.4',
        id: 'genex',
        kind: 'gene-phenotype-map',
        synthetic: false,
        provenance,
        gene: 'GENEX',
        hgncId: 'HGNC:900001',
        origin: 'cpic',
        pharmvarVersion: '999.0.0',
        copyNumberSupport: { maxCopies: 4, multiplierMethod: 'linear', copyableAlleles: ['*1'] },
        alleles: [
          { name: '*1', function: 'Normal function', activityValue: 1 },
          { name: '*4', function: 'No function', activityValue: 0 },
        ],
        phenotypes: ['Poor', 'Normal', 'Ultrarapid'],
        method: {
          type: 'activity-score',
          ranges: [
            { min: 0, minInclusive: true, max: 0.5, maxInclusive: true, phenotype: 'Poor' },
            { min: 0.5, minInclusive: false, max: 2, maxInclusive: true, phenotype: 'Normal' },
            { min: 2, minInclusive: false, max: 10, maxInclusive: true, phenotype: 'Ultrarapid' },
          ],
        },
      }),
    );

    const makeGuideline = (id: string, code: string, label: string, recText: string, includeContext = true) =>
      sign({
        schemaVersion: '1.4',
        id,
        kind: 'guideline',
        synthetic: false,
        provenance,
        guidelineVersion: '2026.1',
        title: `DrugP (${label})`,
        drug: 'drugp',
        rxcui: '9900000001',
        cpicLevel: 'A',
        ...(includeContext ? { context: { indication: { system: 'snomed', code, label }, population: 'adult' } } : {}),
        genes: ['GENEX'],
        supersedes: [],
        recommendations: ['Poor', 'Normal', 'Ultrarapid'].map((p) => ({
          when: { GENEX: p },
          locator: { table: 'Table 1', row: p },
          verification: { state: 'verified', verifiedBy: 'Test Pharmacist', verifiedAt: '2026-11-30' },
          strength: 'Strong',
          recommendationText: `${recText} (${p})`,
          origin: 'cpic',
        })),
      });

    await writeJson(join(dir, 'guidelines/drugp-pci.json'), makeGuideline('drugp-pci', '415070008', 'PCI', 'Use alternative antiplatelet'));
    await writeJson(join(dir, 'guidelines/drugp-stroke.json'), makeGuideline('drugp-stroke', '230690007', 'Stroke', 'Use stroke protocol'));
    if (options.includeContextFreeMix) {
      await writeJson(join(dir, 'guidelines/drugp-any.json'), makeGuideline('drugp-any', '0', 'Any', 'Generic', false));
    }
    return dir;
  }

  it('loads multiple signed schema 1.4 guidelines for one (drug, genes) under production rules when contexts differ', async () => {
    const dir = await buildSchema14Dir();
    const set = await loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    expect(set.guidelinesForDrug('drugp').map((g) => g.id)).toEqual(['drugp-pci', 'drugp-stroke']);
    expect(set.drugForRxcui('9900000001')).toBe('drugp');
    expect(set.geneForHgnc('HGNC:900001')).toBe('GENEX');
  });

  it('refuses mixing a context-free guideline with context-scoped guidelines for the same drug and genes', async () => {
    const dir = await buildSchema14Dir({ includeContextFreeMix: true });
    const problems = await problemsOf(dir, 'production');
    expect(problems.join('\n')).toContain('cannot mix context-free and context-scoped guidelines');
  });

  it('refuses semantically overlapping guideline contexts for the same drug and genes', async () => {
    const dir = await buildSchema14Dir();
    const strokeFile = await readJson(join(dir, 'guidelines/drugp-stroke.json'));
    const overlapping = {
      ...strokeFile,
      id: 'drugp-pci-all',
      context: { indication: { system: 'snomed', code: '415070008', label: 'PCI' }, population: 'all' },
      review: { status: 'unreviewed' },
    };
    const hash = contentSha256(overlapping as never);
    await writeJson(join(dir, 'guidelines/drugp-pci-all.json'), {
      ...overlapping,
      review: {
        status: 'reviewed',
        reviewedBy: 'Test Pharmacist',
        reviewedAt: '2026-11-30',
        contentSha256: hash,
        signatures: [signatureBy(a, 'drugp-pci-all', hash), signatureBy(b, 'drugp-pci-all', hash)],
      },
    });
    const problems = await problemsOf(dir, 'production');
    expect(problems.join('\n')).toContain('overlapping clinical contexts');
  });

  it('loads signed schema 1.5 guidelines with row predicates, guards no-result coverage gaps, and validates activity-score maps', async () => {
    const dir = await tempDir();
    await mkdir(join(dir, 'phenotypes'), { recursive: true });
    await mkdir(join(dir, 'guidelines'), { recursive: true });
    const provenance = {
      source: 'SYNTHETIC TEST',
      sourceUrl: 'https://example.invalid/cpic',
      retrievedAt: '2026-12-21',
      sourceVersion: '2026.2',
      license: 'cc0-1.0' as const,
      redistribution: 'allowed' as const,
    };
    const sign = (file: Record<string, unknown>) => {
      const hash = contentSha256({ ...file, review: { status: 'unreviewed' } } as never);
      return {
        ...file,
        review: {
          status: 'reviewed' as const,
          reviewedBy: 'Test Pharmacist',
          reviewedAt: '2026-12-21',
          contentSha256: hash,
          signatures: [signatureBy(a, String(file.id), hash), signatureBy(b, String(file.id), hash)],
        },
      };
    };

    await writeJson(
      join(dir, 'phenotypes/genex.json'),
      sign({
        schemaVersion: '1.5',
        id: 'genex',
        kind: 'gene-phenotype-map',
        synthetic: false,
        provenance,
        gene: 'GENEX',
        hgncId: 'HGNC:900001',
        origin: 'cpic',
        pharmvarVersion: '999.0.0',
        alleles: [
          { name: '*1', function: 'Normal function', activityValue: 1 },
          { name: '*2', function: 'Decreased function', activityValue: 0.5 },
          { name: '*3', function: 'No function', activityValue: 0 },
        ],
        phenotypes: ['Poor', 'Normal'],
        method: {
          type: 'activity-score',
          ranges: [
            { min: 0, minInclusive: true, max: 1, maxInclusive: true, phenotype: 'Poor' },
            { min: 1, minInclusive: false, max: 2, maxInclusive: true, phenotype: 'Normal' },
          ],
        },
      }),
    );

    await writeJson(
      join(dir, 'phenotypes/geney.json'),
      sign({
        schemaVersion: '1.5',
        id: 'geney',
        kind: 'gene-phenotype-map',
        synthetic: false,
        provenance,
        gene: 'GENEY',
        hgncId: 'HGNC:900002',
        origin: 'cpic',
        pharmvarVersion: '999.0.0',
        alleles: [{ name: '*15:02', function: 'Positive' }],
        phenotypes: ['Positive', 'Negative'],
        method: {
          type: 'allele-carrier',
          rows: [
            { allele: '*15:02', carrierState: 'positive', phenotype: 'Positive' },
            { allele: '*15:02', carrierState: 'negative', phenotype: 'Negative' },
          ],
        },
      }),
    );

    const verified = { state: 'verified', verifiedBy: 'Test Pharmacist', verifiedAt: '2026-12-21' };
    const makeRec = (when: Record<string, string>, row: string, whenPredicates?: Record<string, unknown>) => ({
      when,
      ...(whenPredicates ? { whenPredicates } : {}),
      locator: { table: 'T1', row },
      verification: verified,
      strength: 'Strong',
      recommendationText: `Action for ${row}`,
      origin: 'cpic',
    });

    await writeJson(
      join(dir, 'guidelines/drugq.json'),
      sign({
        schemaVersion: '1.5',
        id: 'drugq',
        kind: 'guideline',
        synthetic: false,
        provenance,
        guidelineVersion: '2026.2',
        title: 'DrugQ Schema 1.5',
        drug: 'drugq',
        rxcui: '9900000002',
        cpicLevel: 'A',
        genes: ['GENEX', 'GENEY'],
        supersedes: [],
        recommendations: [
          makeRec({ GENEX: 'Poor', GENEY: 'Positive' }, 'P+Pos', { activityScores: { GENEX: { exact: [0] } } }),
          makeRec({ GENEX: 'Poor', GENEY: 'Positive' }, 'P05+Pos', { activityScores: { GENEX: { exact: [0.5, 1] } } }),
          makeRec({ GENEX: 'Poor', GENEY: 'Negative' }, 'P+Neg'),
          makeRec({ GENEX: 'Normal', GENEY: 'Positive' }, 'N+Pos'),
          makeRec({ GENEX: 'Normal', GENEY: 'Negative' }, 'N+Neg'),
          makeRec({ GENEX: 'Normal' }, 'N+NoResult', { genePresence: { GENEY: 'no-result' } }),
        ],
      }),
    );

    const set = await loadKnowledge({ directory: dir, mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    expect(set.drugForRxcui('9900000002')).toBe('drugq');
    expect(set.geneForHgnc('HGNC:900001')).toBe('GENEX');

    // Dropping Normal+Positive while keeping Normal+NoResult must STILL fail production coverage check!
    await writeJson(
      join(dir, 'guidelines/drugq.json'),
      sign({
        schemaVersion: '1.5',
        id: 'drugq',
        kind: 'guideline',
        synthetic: false,
        provenance,
        guidelineVersion: '2026.2',
        title: 'DrugQ Schema 1.5 Gap',
        drug: 'drugq',
        rxcui: '9900000002',
        cpicLevel: 'A',
        genes: ['GENEX', 'GENEY'],
        supersedes: [],
        recommendations: [
          makeRec({ GENEX: 'Poor', GENEY: 'Positive' }, 'P+Pos'),
          makeRec({ GENEX: 'Poor', GENEY: 'Negative' }, 'P+Neg'),
          makeRec({ GENEX: 'Normal', GENEY: 'Negative' }, 'N+Neg'),
          makeRec({ GENEX: 'Normal' }, 'N+NoResult', { genePresence: { GENEY: 'no-result' } }),
        ],
      }),
    );
    const gapProblems = await problemsOf(dir, 'production');
    expect(gapProblems.join('\n')).toContain('has no cell for GENEX "Normal" + GENEY "Positive"');

    // Using activityScores on an allele-carrier gene (GENEY) must be refused
    await writeJson(
      join(dir, 'guidelines/drugq.json'),
      sign({
        schemaVersion: '1.5',
        id: 'drugq',
        kind: 'guideline',
        synthetic: false,
        provenance,
        guidelineVersion: '2026.2',
        title: 'DrugQ Bad Activity Score Gene',
        drug: 'drugq',
        rxcui: '9900000002',
        cpicLevel: 'A',
        genes: ['GENEX', 'GENEY'],
        supersedes: [],
        recommendations: [
          makeRec({ GENEX: 'Poor', GENEY: 'Positive' }, 'P+Pos', { activityScores: { GENEY: { exact: [1] } } }),
          makeRec({ GENEX: 'Poor', GENEY: 'Negative' }, 'P+Neg'),
          makeRec({ GENEX: 'Normal', GENEY: 'Positive' }, 'N+Pos'),
          makeRec({ GENEX: 'Normal', GENEY: 'Negative' }, 'N+Neg'),
        ],
      }),
    );
    const badAsProblems = await problemsOf(dir, 'production');
    expect(badAsProblems.join('\n')).toContain('does not map activity scores');
  });
});
