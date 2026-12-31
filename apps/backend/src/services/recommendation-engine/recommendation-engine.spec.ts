import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CPIC_STRENGTHS, type DrugResult, type EvaluationResult, evaluationResultSchema, type GeneInput, REASON_OUTCOME } from '@telesphoros/cpic-schema';
import { RECOMMENDATION_STRENGTHS } from '@telesphoros/shared-types';
import { loadKnowledge } from '../knowledge/knowledge-loader';
import { KnowledgeSet } from '../knowledge/knowledge-set';
import { cleanupTempDirs, copyOf, readJson, reviewedCopyOf, SYNTHETIC_DIR, tempDir, TEST_SIGNER_KEYS, writeJson } from '../../../test/helpers/knowledge';
import { EngineInputError, evaluate } from './recommendation-engine';

let knowledge: KnowledgeSet;
beforeAll(async () => {
  knowledge = await loadKnowledge({ directory: SYNTHETIC_DIR, mode: 'non-production' });
});
afterAll(cleanupTempDirs);

const canonical = (gene: string, phenotype: string): GeneInput => ({ gene, state: 'canonical', phenotype });
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

describe('evaluate: contract', () => {
  it('always returns a result that matches the published result schema, and names the knowledge it used', () => {
    const result = evaluate(knowledge, [canonical('GENEA', 'Synthetic Normal'), canonical('GENEE', 'Synthetic Fast')]);
    expect(evaluationResultSchema.safeParse(result).success).toBe(true);
    expect(result.knowledgeSetId).toBe(knowledge.id);
  });

  it('shares its strength vocabulary with the API types, so the two cannot drift apart', () => {
    expect([...CPIC_STRENGTHS]).toEqual([...RECOMMENDATION_STRENGTHS]);
  });

  it.each([
    ['a lower-case gene', [{ gene: 'genea', state: 'canonical', phenotype: 'x' }], {}],
    ['an unknown state', [{ gene: 'GENEA', state: 'absent' }], {}],
    ['an unknown key', [{ gene: 'GENEA', state: 'null', extra: 1 }], {}],
    ['a reason only the engine may give', [{ gene: 'GENEA', state: 'unresolved', reasonCode: 'gene-absent' }], {}],
    ['a badly written drug name', [], { drugs: ['Not A Drug!'] }],
    ['too many inputs', Array.from({ length: 201 }, () => canonical('GENEA', 'x')), {}],
  ])('refuses %s with an error that repeats none of the input', (_name, inputs, options) => {
    let thrown: unknown;
    try {
      evaluate(knowledge, inputs as never, options as never);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(EngineInputError);
    expect(String((thrown as Error).message)).not.toMatch(/genea|Not A Drug/i);
  });
});

describe('evaluate: what may be shown, checked over EVERY combination of states for the combined table’s genes', () => {
  // Every way GENEA and GENEE can arrive, including the ways that must never produce a recommendation.
  const forGene = (gene: string, phenotypes: string[], diplotype?: string): GeneInput[][] => [
    [], // absent
    ...phenotypes.map((phenotype) => [canonical(gene, phenotype)]),
    [canonical(gene, 'Not A Canonical Term')],
    [{ gene, state: 'null' }],
    [{ gene, state: 'unresolved', reasonCode: 'other-gene-unresolved' }],
    [{ gene, state: 'unresolved', reasonCode: 'association-abstained' }],
    [canonical(gene, phenotypes[0]!), canonical(gene, phenotypes[0]!)], // duplicate, identical
    [canonical(gene, phenotypes[0]!), canonical(gene, phenotypes[1]!)], // duplicate, different
    ...(diplotype ? [[{ gene, state: 'diplotype', diplotype } as GeneInput], [{ gene, state: 'diplotype', diplotype: '*9/*9' } as GeneInput]] : []),
  ];
  const geneA = forGene('GENEA', ['Synthetic Normal', 'Synthetic Intermediate', 'Synthetic Poor'], '*1/*3');
  const geneE = forGene('GENEE', ['Synthetic Fast', 'Synthetic Slow']);
  let allWording: string[];
  let all: { inputs: GeneInput[]; result: EvaluationResult }[];
  let results: DrugResult[];
  beforeAll(() => {
    allWording = knowledge
      .drugs()
      .flatMap((drug) =>
        knowledge
          .guidelinesForDrug(drug)
          .flatMap((guideline) => guideline.recommendations.flatMap((row) => [row.recommendationText, ...(row.implication ? [row.implication] : [])])),
      );
    all = [];
    for (const a of geneA)
      for (const e of geneE) {
        const inputs = [...a, ...e];
        all.push({ inputs, result: evaluate(knowledge, inputs) });
      }
    results = all.flatMap(({ result }) => result.results);
  });

  it('the sweep is large enough to mean something, and reaches every outcome', () => {
    expect(all.length).toBeGreaterThan(100);
    const floors = { shown: 20, held: 100, abstained: 5, 'no-published-recommendation': 2 } as const;
    for (const [outcome, floor] of Object.entries(floors)) {
      expect(results.filter((r) => r.outcome === outcome).length).toBeGreaterThanOrEqual(floor);
    }
    expect(all.every(({ result }) => evaluationResultSchema.safeParse(result).success)).toBe(true);
  });

  it('a result is shown only for a verified cell found by an independent lookup, with every gene canonical', () => {
    const shown = results.filter((r): r is Extract<DrugResult, { outcome: 'shown' }> => r.outcome === 'shown');
    expect(shown.length).toBeGreaterThan(20);
    for (const result of shown) {
      const guideline = knowledge.guidelinesForDrug(result.drug).find((g) => g.id === result.citation.guidelineId)!;
      const row = guideline.recommendations.find((candidate) => result.geneStates.every((gene) => candidate.when[gene.gene] === gene.phenotype))!;
      expect(row).toBeDefined();
      expect(row.verification.state).toBe('verified');
      expect(result.citation.verification).toBe('verified');
      expect(result.recommendationText).toBe(row.recommendationText);
      expect(result.strength).toBe(row.strength);
      expect(row.strength).not.toBe('No recommendation');
      expect(result.citation.locator).toEqual({ table: row.locator.table, row: row.locator.row, column: row.locator.column ?? null });
      expect(result.geneStates.every((gene) => gene.state === 'canonical')).toBe(true);
    }
  });

  it('whenever any gene behind a result is not a clean canonical phenotype, the result is never shown or "no published recommendation"', () => {
    for (const result of results) {
      if (result.outcome === 'no-guideline') continue;
      if (result.geneStates.some((gene) => gene.state !== 'canonical')) {
        expect(['held', 'abstained']).toContain(result.outcome);
      }
    }
  });

  it('the wording of a held, abstained or unverified-cell result never appears anywhere in it', () => {
    for (const result of results) {
      if (result.outcome !== 'held' && result.outcome !== 'abstained') continue;
      const text = JSON.stringify(result);
      for (const wording of allWording) expect(text.includes(wording)).toBe(false);
    }
    // ...including the cells that exist but are not verified.
    const heldWithCell = results.filter((r): r is Extract<DrugResult, { outcome: 'held' }> => r.outcome === 'held' && r.citation !== null);
    expect(heldWithCell.some((r) => r.reasonCode === 'out-of-review-scope')).toBe(true);
    expect(heldWithCell.some((r) => r.reasonCode === 'cell-disputed')).toBe(true);
  });

  it('"no published recommendation" always comes from a verified cell that says so, with its citation; a missing cell is never read as one', () => {
    const none = results.filter((r): r is Extract<DrugResult, { outcome: 'no-published-recommendation' }> => r.outcome === 'no-published-recommendation');
    expect(none.length).toBeGreaterThanOrEqual(2);
    for (const result of none) {
      expect(result.citation).not.toBeNull();
      expect(result.strength).toBe('No recommendation');
    }
    expect(results.some((r) => r.outcome === 'held' && r.reasonCode === 'knowledge-gap')).toBe(true);
  });

  it('every non-shown result carries a reason whose outcome is the one it reports', () => {
    for (const result of results) {
      if (result.outcome === 'shown') continue;
      expect(REASON_OUTCOME[result.reasonCode]).toBe(result.outcome);
    }
  });

  it('a table replaced by a combined one is never shown on its own, whatever the genes do', () => {
    const drugv = results.filter((r) => r.drug === 'drugv');
    expect(drugv.length).toBe(all.length); // exactly one result per evaluation
    for (const result of drugv) {
      expect(result.genes).toEqual(['GENEA', 'GENEE']);
      if (result.outcome === 'shown' || result.outcome === 'held' || result.outcome === 'no-published-recommendation') {
        expect(result.citation?.guidelineId ?? 'drugv-genea-genee').toBe('drugv-genea-genee');
      }
    }
  });
});

describe('evaluate: determinism and purity', () => {
  const inputs: GeneInput[] = [canonical('GENEC', 'Synthetic Alpha'), canonical('GENEA', 'Synthetic Intermediate'), { gene: 'GENEB', state: 'diplotype', diplotype: '*2/*4' }];

  it('gives identical output for identical input, in a fixed order', () => {
    const first = evaluate(knowledge, inputs);
    for (let i = 0; i < 5; i += 1) expect(evaluate(knowledge, inputs)).toEqual(first);
    expect(first.geneStates.map((g) => g.gene)).toEqual([...first.geneStates.map((g) => g.gene)].sort());
    expect(first.results.map((r) => r.drug)).toEqual([...first.results.map((r) => r.drug)].sort());
  });

  it('does not depend on the order of inputs or of drugs, and a repeated drug is evaluated once', () => {
    const forward = evaluate(knowledge, inputs, { drugs: ['drugx', 'drugy'] });
    expect(evaluate(knowledge, [...inputs].reverse(), { drugs: ['drugy', 'drugx', 'drugx'] })).toEqual(forward);
  });

  it('does not change its inputs or the knowledge', () => {
    const frozen = deepFreeze(structuredClone(inputs));
    const before = JSON.stringify(knowledge.guidelinesForDrug('drugv'));
    expect(() => evaluate(knowledge, frozen, deepFreeze({ drugs: ['drugx', 'drugv'] }))).not.toThrow();
    expect(JSON.stringify(knowledge.guidelinesForDrug('drugv'))).toBe(before);
  });

  it('an empty drug list means "no drugs", not "all drugs"', () => {
    expect(evaluate(knowledge, inputs, { drugs: [] }).results).toEqual([]);
    expect(evaluate(knowledge, inputs).results.length).toBeGreaterThan(0);
  });
});

describe('evaluate: privacy', () => {
  it('never copies a value from the report into a result', () => {
    const result = evaluate(knowledge, [
      canonical('GENEA', 'SECRET-PHENOTYPE'),
      { gene: 'GENEC', state: 'diplotype', diplotype: '*SECRET-ONE|*1' },
      { gene: 'GENEB', state: 'diplotype', diplotype: '*SECRET-TWO/*1' },
    ]);
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });
});

describe('evaluate: when no guidelines are loaded', () => {
  let empty: KnowledgeSet;
  beforeAll(async () => {
    const dir = await tempDir();
    await mkdir(join(dir, 'guidelines'));
    await writeFile(join(dir, 'guidelines/.gitkeep'), '');
    empty = await loadKnowledge({ directory: dir, mode: 'production' });
  });

  it('says so for a requested drug, and cannot interpret any gene', () => {
    const result = evaluate(empty, [canonical('GENEA', 'Synthetic Normal')], { drugs: ['drugx'] });
    expect(result.geneStates).toEqual([{ gene: 'GENEA', state: 'unresolved', phenotype: null, diplotype: null, activityScore: null, reasonCode: 'no-gene-definition' }]);
    expect(result.results).toEqual([{ outcome: 'no-guideline', drug: 'drugx', genes: [], geneStates: [], reasonCode: 'no-guideline-for-drug' }]);
  });

  it('has nothing to evaluate when no drug is named', () => {
    expect(evaluate(empty, [canonical('GENEA', 'Synthetic Normal')]).results).toEqual([]);
  });
});

describe('evaluate: standard identifiers on results (spec 033 K2-6)', () => {
  // Expected identifiers are written by hand from data/fixtures/knowledge/synthetic-identifiers, never read back from the engine.
  const IDENTIFIERS_DIR = join(SYNTHETIC_DIR, '../synthetic-identifiers');
  const STRUCTURED_DIR = join(SYNTHETIC_DIR, '../synthetic-structured');
  const PHENOTYPES_A = ['Synthetic Normal', 'Synthetic Intermediate', 'Synthetic Poor'];
  const PHENOTYPES_B = ['Synthetic Low', 'Synthetic Medium', 'Synthetic High'];
  const GENE_A = { gene: 'GENEA', hgncId: 'syn-hgnc-genea', pharmvarVersion: 'syn-pharmvar-1.0' };
  const GENE_B = { gene: 'GENEB', hgncId: 'syn-hgnc-geneb', pharmvarVersion: 'syn-pharmvar-1.0' };
  let identified: KnowledgeSet;
  let structured: KnowledgeSet;
  beforeAll(async () => {
    identified = await loadKnowledge({ directory: IDENTIFIERS_DIR, mode: 'non-production' });
    structured = await loadKnowledge({ directory: STRUCTURED_DIR, mode: 'non-production' });
  });
  const run = (set: KnowledgeSet, a: string, b: string) => evaluate(set, [canonical('GENEA', a), canonical('GENEB', b)]).results;
  const byDrug = (results: DrugResult[], drug: string) => results.find((result) => result.drug === drug)!;

  it('copies the RxCUI, the HGNC id and PharmVar release of each gene, and the origin of the cell', () => {
    const results = run(identified, 'Synthetic Normal', 'Synthetic Low');
    expect(byDrug(results, 'drugz')).toMatchObject({ outcome: 'shown', identifiers: { rxcui: 'syn-rxcui-drugz', genes: [GENE_A, GENE_B], origin: 'cpic' } });
    expect(byDrug(results, 'drugq')).toMatchObject({ outcome: 'shown', identifiers: { rxcui: 'syn-rxcui-drugq', genes: [GENE_A], origin: 'cpic' } });
    const intermediate = run(identified, 'Synthetic Intermediate', 'Synthetic Low');
    expect(byDrug(intermediate, 'drugq')).toMatchObject({ outcome: 'shown', identifiers: { origin: 'pharmgkb' } });
    // an unverified cell is held without its wording, but still names its identifiers so a reviewer can find it
    expect(byDrug(intermediate, 'drugz')).toMatchObject({ outcome: 'held', reasonCode: 'out-of-review-scope', identifiers: { rxcui: 'syn-rxcui-drugz', origin: 'unknown' } });
    expect(byDrug(run(identified, 'Synthetic Poor', 'Synthetic High'), 'drugz')).toMatchObject({ outcome: 'no-published-recommendation', identifiers: { origin: 'cpic' } });
  });

  it('never changes an outcome: over every combination, results equal those from the same cells without identifiers', () => {
    for (const a of PHENOTYPES_A) {
      for (const b of PHENOTYPES_B) {
        const withIds = run(identified, a, b).map((result) => {
          const { identifiers: _ids, ...rest } = result as DrugResult & { identifiers?: unknown };
          void _ids;
          return rest;
        });
        expect({ a, b, results: withIds }).toEqual({ a, b, results: run(structured, a, b) });
        expect(evaluationResultSchema.safeParse(evaluate(identified, [canonical('GENEA', a), canonical('GENEB', b)])).success).toBe(true);
      }
    }
  });

  it('adds nothing to results from schema 1.2 knowledge, or where no cell applies', () => {
    for (const result of evaluate(knowledge, [canonical('GENEA', 'Synthetic Normal'), canonical('GENEE', 'Synthetic Fast')]).results) expect('identifiers' in result).toBe(false);
    // GENEB missing: the combined table is held with no cell, so there is nothing to identify
    const held = byDrug(evaluate(identified, [canonical('GENEA', 'Synthetic Normal')]).results, 'drugz');
    expect(held).toMatchObject({ outcome: 'held', citation: null });
    expect('identifiers' in held).toBe(false);
    // a combination with no cell
    const none = byDrug(run(identified, 'Synthetic Intermediate', 'Synthetic High'), 'drugz');
    expect(none).toMatchObject({ outcome: 'held', reasonCode: 'knowledge-gap', citation: null });
    expect('identifiers' in none).toBe(false);
  });

  it('adds nothing when any gene map the guideline reads is still schema 1.2', async () => {
    const dir = await copyOf(IDENTIFIERS_DIR);
    const path = join(dir, 'phenotypes/geneb.json');
    const { hgncId: _h, origin: _o, pharmvarVersion: _p, ...map } = (await readJson(path)) as unknown as Record<string, unknown>;
    void [_h, _o, _p];
    await writeJson(path, { ...map, schemaVersion: '1.2' });
    const results = run(await loadKnowledge({ directory: dir, mode: 'non-production' }), 'Synthetic Normal', 'Synthetic Low');
    expect('identifiers' in byDrug(results, 'drugz')).toBe(false); // reads GENEB
    expect(byDrug(results, 'drugq')).toMatchObject({ identifiers: { rxcui: 'syn-rxcui-drugq' } }); // reads GENEA only
  });
});

describe('evaluate: the signers of the cited file are named in the citation (audit CLIN-01)', () => {
  const drugx = (set: KnowledgeSet) =>
    evaluate(set, [canonical('GENEA', 'Synthetic Normal')], { drugs: ['drugx'] }).results.find((r) => (r.genes as readonly string[]).includes('GENEA'))!;

  it('names the signers whose signatures the production load verified', async () => {
    const signed = await loadKnowledge({ directory: await reviewedCopyOf(SYNTHETIC_DIR), mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    const result = drugx(signed);
    expect(result.outcome).toBe('shown');
    expect(result.outcome === 'shown' && result.citation.signedBy).toEqual(['test-signer-a', 'test-signer-b']);
    expect(evaluationResultSchema.safeParse(evaluate(signed, [canonical('GENEA', 'Synthetic Normal')])).success).toBe(true);
  });

  it('adds nothing outside production, so every existing citation keeps its exact shape', () => {
    const result = drugx(knowledge);
    expect(result.outcome === 'shown' && 'signedBy' in result.citation).toBe(false);
  });
});

describe('evaluate: a combination with no cell is held, never "no published recommendation" (audit DATA-01)', () => {
  // In the synthetic fixtures drugy-geneb has no cell for GENEB "Synthetic High", and the combined drugv-genea-genee, which replaces
  // drugv-genea, has none for Poor + Slow although drugv-genea has a verified Strong cell for Poor.
  // drugx has a table per gene; the first gene named picks the table.
  const only = (set: KnowledgeSet, inputs: GeneInput[], drug: string) =>
    evaluate(set, inputs, { drugs: [drug] }).results.find((result) => (result.genes as readonly string[]).includes(inputs[0]!.gene))!;
  const gap = { outcome: 'held', reasonCode: 'knowledge-gap', citation: null };

  it('a phenotype the table has no cell for is held as knowledge-gap, with no citation, strength or wording', () => {
    const result = only(knowledge, [canonical('GENEB', 'Synthetic High')], 'drugy');
    expect(result).toMatchObject(gap);
    expect(result).not.toHaveProperty('recommendationText');
    expect(result).not.toHaveProperty('strength');
    expect(REASON_OUTCOME['knowledge-gap']).toBe('held');
  });

  it('a combination missing from a combined table is held; the single-gene table it replaces is not consulted', () => {
    expect(only(knowledge, [canonical('GENEA', 'Synthetic Poor'), canonical('GENEE', 'Synthetic Slow')], 'drugv')).toMatchObject(gap);
  });

  it('control: a verified "No recommendation" cell still reports no-published-recommendation, with its citation and wording', () => {
    const result = only(knowledge, [canonical('GENEC', 'Synthetic Beta')], 'drugx');
    expect(result).toMatchObject({ outcome: 'no-published-recommendation', reasonCode: 'no-published-recommendation', strength: 'No recommendation' });
    expect(result.outcome === 'no-published-recommendation' && result.citation).toMatchObject({ guidelineId: 'drugx-genec' });
  });

  it('a combination the signed file marks as not covered is held the same way: nothing published says what to do', async () => {
    const signed = await loadKnowledge({ directory: await reviewedCopyOf(SYNTHETIC_DIR), mode: 'production', signerKeys: TEST_SIGNER_KEYS });
    const drugv = signed.guidelinesForDrug('drugv').find((guideline) => guideline.id === 'drugv-genea-genee')!;
    expect(drugv.notCovered).toEqual([{ when: { GENEA: 'Synthetic Poor', GENEE: 'Synthetic Slow' }, note: expect.any(String) }]);
    expect(only(signed, [canonical('GENEA', 'Synthetic Poor'), canonical('GENEE', 'Synthetic Slow')], 'drugv')).toMatchObject(gap);
    expect(only(signed, [canonical('GENEB', 'Synthetic High')], 'drugy')).toMatchObject(gap);
  });
});

describe('evaluate: schema 1.4 context predicates, CNV, carrier, and enzyme activity (spec 054)', () => {
  it('routes context-scoped guidelines by indication/population and holds when context is missing or unmatched', async () => {
    const provenance = {
      source: 'SYNTHETIC TEST',
      sourceUrl: 'https://example.invalid/syn',
      retrievedAt: '2026-11-30',
      sourceVersion: '1',
      license: 'proprietary' as const,
      redistribution: 'restricted' as const,
    };
    const base14 = { schemaVersion: '1.4' as const, synthetic: true, provenance, review: { status: 'unreviewed' as const } };
    const set = new KnowledgeSet(
      'a'.repeat(64),
      'non-production',
      [
        {
          ...base14,
          id: 'genex',
          kind: 'gene-phenotype-map',
          gene: 'GENEX',
          hgncId: 'syn-hgnc-genex',
          origin: 'cpic',
          pharmvarVersion: 'syn-pharmvar-1',
          copyNumberSupport: { maxCopies: 4, multiplierMethod: 'linear', copyableAlleles: ['*1'] },
          alleles: [
            { name: '*1', function: 'Normal function', activityValue: 1 },
            { name: '*4', function: 'No function', activityValue: 0 },
          ],
          phenotypes: ['Poor', 'Ultrarapid'],
          method: {
            type: 'activity-score',
            ranges: [
              { min: 0, minInclusive: true, max: 1, maxInclusive: true, phenotype: 'Poor' },
              { min: 2, minInclusive: true, max: 10, maxInclusive: true, phenotype: 'Ultrarapid' },
            ],
          },
        },
        {
          ...base14,
          id: 'geneh',
          kind: 'gene-phenotype-map',
          gene: 'GENEH',
          hgncId: 'syn-hgnc-geneh',
          origin: 'cpic',
          pharmvarVersion: 'syn-pharmvar-1',
          alleles: [{ name: '*57:01', function: 'Risk allele' }],
          phenotypes: ['Positive', 'Negative'],
          method: {
            type: 'allele-carrier',
            rows: [
              { allele: '*57:01', carrierState: 'positive', phenotype: 'Positive' },
              { allele: '*57:01', carrierState: 'negative', phenotype: 'Negative' },
            ],
          },
        },
        {
          ...base14,
          id: 'geneg',
          kind: 'gene-phenotype-map',
          gene: 'GENEG',
          hgncId: 'syn-hgnc-geneg',
          origin: 'cpic',
          phenotypes: ['Deficient', 'Normal'],
          method: {
            type: 'quantitative-activity',
            unit: 'U/g Hb',
            ranges: [
              { min: 0, minInclusive: true, max: 4.5, maxInclusive: false, phenotype: 'Deficient' },
              { min: 4.5, minInclusive: true, max: 100, maxInclusive: true, phenotype: 'Normal' },
            ],
          },
        },
      ],
      [
        {
          ...base14,
          id: 'drugp-pci',
          kind: 'guideline',
          guidelineVersion: '2026.1',
          title: 'DrugP PCI',
          drug: 'drugp',
          rxcui: 'syn-rxcui-drugp',
          cpicLevel: 'A',
          context: { indication: { system: 'snomed', code: '415070008', label: 'PCI' }, population: 'adult' },
          genes: ['GENEX'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEX: 'Ultrarapid' },
              locator: { table: 'T1', row: 'Ultrarapid' },
              verification: { state: 'verified', verifiedBy: 'SYN', verifiedAt: '2026-11-30' },
              strength: 'Strong',
              recommendationText: 'PCI ultrarapid text.',
              origin: 'cpic',
            },
          ],
        },
        {
          ...base14,
          id: 'drugp-stroke',
          kind: 'guideline',
          guidelineVersion: '2026.1',
          title: 'DrugP Stroke',
          drug: 'drugp',
          rxcui: 'syn-rxcui-drugp',
          cpicLevel: 'A',
          context: { indication: { system: 'snomed', code: '230690007', label: 'Stroke' }, population: 'adult' },
          genes: ['GENEX'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEX: 'Ultrarapid' },
              locator: { table: 'T2', row: 'Ultrarapid' },
              verification: { state: 'verified', verifiedBy: 'SYN', verifiedAt: '2026-11-30' },
              strength: 'Moderate',
              recommendationText: 'Stroke ultrarapid text.',
              origin: 'cpic',
            },
          ],
        },
        {
          ...base14,
          id: 'drugh-hla',
          kind: 'guideline',
          guidelineVersion: '2026.1',
          title: 'DrugH HLA',
          drug: 'drugh',
          rxcui: 'syn-rxcui-drugh',
          genes: ['GENEH'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEH: 'Positive' },
              locator: { table: 'T1', row: 'Positive' },
              verification: { state: 'verified', verifiedBy: 'SYN', verifiedAt: '2026-11-30' },
              strength: 'Strong',
              recommendationText: 'Avoid DrugH.',
              origin: 'cpic',
            },
          ],
        },
        {
          ...base14,
          id: 'drugg-g6pd',
          kind: 'guideline',
          guidelineVersion: '2026.1',
          title: 'DrugG G6PD',
          drug: 'drugg',
          rxcui: 'syn-rxcui-drugg',
          genes: ['GENEG'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEG: 'Deficient' },
              locator: { table: 'T1', row: 'Deficient' },
              verification: { state: 'verified', verifiedBy: 'SYN', verifiedAt: '2026-11-30' },
              strength: 'Strong',
              recommendationText: 'Avoid DrugG.',
              origin: 'cpic',
            },
          ],
        },
      ],
      [],
    );

    const inputs: GeneInput[] = [
      { gene: 'GENEX', state: 'diplotype', diplotype: '*1x2/*4', callSource: 'lab-report' },
      { gene: 'GENEH', state: 'carrier', allele: '*57:01', carrierState: 'positive', callSource: 'lab-report' },
      { gene: 'GENEG', state: 'activity', value: 3.0, unit: 'U/g Hb', callSource: 'lab-report' },
    ];

    // Without context: drugp fails closed as held/clinical-context-required; context-free drugh and drugg still evaluate
    const noCtx = evaluate(set, inputs);
    expect(noCtx.results.find((r) => r.drug === 'drugp')).toMatchObject({ outcome: 'held', reasonCode: 'clinical-context-required', citation: null });
    expect(noCtx.results.find((r) => r.drug === 'drugh')).toMatchObject({ outcome: 'shown', recommendationText: 'Avoid DrugH.' });
    expect(noCtx.results.find((r) => r.drug === 'drugg')).toMatchObject({ outcome: 'shown', recommendationText: 'Avoid DrugG.' });

    // Gene problems still take precedence over missing clinical context on context-scoped guidelines
    const absentGeneNoCtx = evaluate(set, [], { drugs: ['drugp'] });
    expect(absentGeneNoCtx.results[0]).toMatchObject({ outcome: 'held', reasonCode: 'gene-absent', citation: null });
    const unresolvedGeneNoCtx = evaluate(set, [{ gene: 'GENEX', state: 'diplotype', diplotype: 'bad', callSource: 'lab-report' }], { drugs: ['drugp'] });
    expect(unresolvedGeneNoCtx.results[0]).toMatchObject({ outcome: 'held', reasonCode: 'malformed-diplotype', citation: null });

    // With matching PCI context: drugp resolves PCI text with schema 1.4 identifiers
    const pciCtx = evaluate(set, inputs, { context: { indicationCode: '415070008', population: 'adult' } });
    expect(pciCtx.results.find((r) => r.drug === 'drugp')).toMatchObject({
      outcome: 'shown',
      recommendationText: 'PCI ultrarapid text.',
      identifiers: { rxcui: 'syn-rxcui-drugp', genes: [{ gene: 'GENEX', hgncId: 'syn-hgnc-genex', pharmvarVersion: 'syn-pharmvar-1' }], origin: 'cpic' },
    });

    // With mismatched context: drugp fails closed
    const badCtx = evaluate(set, inputs, { context: { indicationCode: '999999', population: 'adult' } });
    expect(badCtx.results.find((r) => r.drug === 'drugp')).toMatchObject({ outcome: 'held', reasonCode: 'knowledge-gap', citation: null });
  });

  it('evaluates schema 1.5 activityScore, weightKg, and explicit no-result predicates and fails closed on missing or ambiguous matches', () => {
    const base15 = {
      schemaVersion: '1.5' as const,
      synthetic: true,
      provenance: {
        source: 'SYNTHETIC',
        sourceUrl: 'https://example.invalid/syn',
        retrievedAt: '2026-12-21',
        sourceVersion: '1.0',
        license: 'cc0-1.0' as const,
        redistribution: 'allowed' as const,
      },
      review: { status: 'unreviewed' as const },
    };

    const verified = { state: 'verified' as const, verifiedBy: 'SYN', verifiedAt: '2026-12-21' };
    const set = new KnowledgeSet(
      'b'.repeat(64),
      'non-production',
      [
        {
          ...base15,
          id: 'genex-as',
          kind: 'gene-phenotype-map',
          gene: 'GENEX',
          hgncId: 'syn-hgnc-genex',
          origin: 'cpic',
          pharmvarVersion: 'syn-pharmvar-1',
          alleles: [
            { name: '*1', function: 'Normal function', activityValue: 1 },
            { name: '*2', function: 'Decreased function', activityValue: 0.5 },
            { name: '*3', function: 'No function', activityValue: 0 },
          ],
          phenotypes: ['Poor', 'Intermediate', 'Normal'],
          method: {
            type: 'activity-score',
            ranges: [
              { min: 0, minInclusive: true, max: 0.5, maxInclusive: true, phenotype: 'Poor' },
              { min: 0.5, minInclusive: false, max: 1.5, maxInclusive: true, phenotype: 'Intermediate' },
              { min: 1.5, minInclusive: false, max: 2, maxInclusive: true, phenotype: 'Normal' },
            ],
          },
        },
        {
          ...base15,
          id: 'geney-carrier',
          kind: 'gene-phenotype-map',
          gene: 'GENEY',
          hgncId: 'syn-hgnc-geney',
          origin: 'cpic',
          pharmvarVersion: 'syn-pharmvar-1',
          alleles: [{ name: '*15:02', function: 'Positive' }],
          phenotypes: ['Positive', 'Negative'],
          method: {
            type: 'allele-carrier',
            rows: [
              { allele: '*15:02', carrierState: 'positive', phenotype: 'Positive' },
              { allele: '*15:02', carrierState: 'negative', phenotype: 'Negative' },
            ],
          },
        },
      ],
      [
        // Activity-score split within a single Intermediate phenotype (AS 1.0 vs AS 1.5)
        {
          ...base15,
          id: 'drugas-genex',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugAS Activity Score Split',
          drug: 'drugas',
          rxcui: 'syn-rxcui-drugas',
          genes: ['GENEX'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEX: 'Intermediate' },
              whenPredicates: { activityScores: { GENEX: { exact: [1] } } },
              locator: { table: 'T2', row: 'IM AS 1.0' },
              verification: verified,
              strength: 'Moderate',
              recommendationText: 'Reduce dose 50% for AS 1.0.',
              origin: 'cpic',
            },
            {
              when: { GENEX: 'Intermediate' },
              whenPredicates: { activityScores: { GENEX: { exact: [1.5] } } },
              locator: { table: 'T2', row: 'IM AS 1.5' },
              verification: verified,
              strength: 'Optional',
              recommendationText: 'Start standard dose with monitoring for AS 1.5.',
              origin: 'cpic',
            },
          ],
        },
        // Pediatric weight boundary (<= 40 kg vs > 40 kg)
        {
          ...base15,
          id: 'drugwt-genex',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugWT Weight Split',
          drug: 'drugwt',
          rxcui: 'syn-rxcui-drugwt',
          genes: ['GENEX'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEX: 'Poor' },
              whenPredicates: { weightKg: { max: 40, maxInclusive: true } },
              locator: { table: 'T3', row: 'PM <=40kg' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Pediatric <=40kg regimen.',
              origin: 'cpic',
            },
            {
              when: { GENEX: 'Poor' },
              whenPredicates: { weightKg: { min: 40, minInclusive: false } },
              locator: { table: 'T3', row: 'PM >40kg' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Adult / >40kg regimen.',
              origin: 'cpic',
            },
          ],
        },
        // Explicit curated no-result cell for GENEY when GENEX is Normal, but NOT when GENEX is Poor
        {
          ...base15,
          id: 'drugpartial-genex-geney',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugPartial Combined',
          drug: 'drugpartial',
          rxcui: 'syn-rxcui-drugpartial',
          genes: ['GENEX', 'GENEY'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEX: 'Normal', GENEY: 'Negative' },
              locator: { table: 'T4', row: 'NM + Neg' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Standard therapy (both tested).',
              origin: 'cpic',
            },
            {
              when: { GENEX: 'Normal' },
              whenPredicates: { genePresence: { GENEY: 'no-result' } },
              locator: { table: 'T4', row: 'NM + No Result' },
              verification: verified,
              strength: 'Moderate',
              recommendationText: 'Use standard therapy when GENEY has no result.',
              origin: 'cpic',
            },
          ],
        },
        // Defense-in-depth: synthetic overlapping rows (bypassing schema check) must fail closed, never pick first
        {
          ...base15,
          id: 'drugambig-genex',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugAmbig Overlap',
          drug: 'drugambig',
          rxcui: 'syn-rxcui-drugambig',
          genes: ['GENEX'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEX: 'Normal' },
              whenPredicates: { activityScores: { GENEX: { min: 1.5, minInclusive: false, max: 2, maxInclusive: true } } },
              locator: { table: 'T5', row: 'Branch A' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Branch A.',
              origin: 'cpic',
            },
            {
              when: { GENEX: 'Normal' },
              whenPredicates: { activityScores: { GENEX: { exact: [2] } } },
              locator: { table: 'T5', row: 'Branch B' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Branch B.',
              origin: 'cpic',
            },
          ],
        },
      ],
      [],
    );

    // 1. Activity score 1.0 (*1/*3) vs 1.5 (*1/*2) vs phenotype-only without score
    const as10 = evaluate(set, [{ gene: 'GENEX', state: 'diplotype', diplotype: '*1/*3', callSource: 'lab-report' }], { drugs: ['drugas'] });
    expect(as10.results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Reduce dose 50% for AS 1.0.',
      identifiers: { rxcui: 'syn-rxcui-drugas', genes: [{ gene: 'GENEX', hgncId: 'syn-hgnc-genex', pharmvarVersion: 'syn-pharmvar-1' }], origin: 'cpic' },
    });
    const as15 = evaluate(set, [{ gene: 'GENEX', state: 'diplotype', diplotype: '*1/*2', callSource: 'lab-report' }], { drugs: ['drugas'] });
    expect(as15.results[0]).toMatchObject({ outcome: 'shown', recommendationText: 'Start standard dose with monitoring for AS 1.5.' });
    const phenoOnly = evaluate(set, [{ gene: 'GENEX', state: 'canonical', phenotype: 'Intermediate', callSource: 'lab-report' }], { drugs: ['drugas'] });
    expect(phenoOnly.results[0]).toMatchObject({ outcome: 'held', reasonCode: 'knowledge-gap', citation: null });

    // 2. Weight boundary: <=40kg vs >40kg vs missing weight
    const pmInput: GeneInput[] = [{ gene: 'GENEX', state: 'diplotype', diplotype: '*3/*3', callSource: 'lab-report' }];
    expect(evaluate(set, pmInput, { drugs: ['drugwt'], context: { weightKg: 40 } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Pediatric <=40kg regimen.',
    });
    expect(evaluate(set, pmInput, { drugs: ['drugwt'], context: { weightKg: 40.1 } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Adult / >40kg regimen.',
    });
    expect(evaluate(set, pmInput, { drugs: ['drugwt'] }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'clinical-context-required',
      citation: null,
    });

    // 3. Explicit no-result cell matches null and absent, NEVER unresolved, and uncurated phenotype still holds with gene reason
    const nmInput: GeneInput = { gene: 'GENEX', state: 'diplotype', diplotype: '*1/*1', callSource: 'lab-report' };
    expect(evaluate(set, [nmInput, { gene: 'GENEY', state: 'null', callSource: 'lab-report' }], { drugs: ['drugpartial'] }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Use standard therapy when GENEY has no result.',
    });
    expect(evaluate(set, [nmInput], { drugs: ['drugpartial'] }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Use standard therapy when GENEY has no result.',
    });
    expect(evaluate(set, [nmInput, { gene: 'GENEY', state: 'diplotype', diplotype: 'bad', callSource: 'lab-report' }], { drugs: ['drugpartial'] }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'malformed-diplotype',
      citation: null,
    });
    // Poor + null/absent has NO curated no-result cell -> holds with original gene reason
    expect(evaluate(set, [...pmInput, { gene: 'GENEY', state: 'null', callSource: 'lab-report' }], { drugs: ['drugpartial'] }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'sentinel-literal-in-source',
      citation: null,
    });
    expect(evaluate(set, pmInput, { drugs: ['drugpartial'] }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'gene-absent',
      citation: null,
    });

    // 4. Ambiguous match (>1 matching rows) fails closed
    expect(evaluate(set, [nmInput], { drugs: ['drugambig'] }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'knowledge-gap',
      citation: null,
    });
  });

  it('evaluates schema 1.5 dailyDose (cross-unit), doseIntent, ageYears, treatmentHistory, therapyPhase, and alternativesAvailable fail-closed', () => {
    const base15 = {
      schemaVersion: '1.5' as const,
      synthetic: true,
      provenance: {
        source: 'SYNTHETIC',
        sourceUrl: 'https://example.invalid/syn',
        retrievedAt: '2026-12-21',
        sourceVersion: '1.0',
        license: 'cc0-1.0' as const,
        redistribution: 'allowed' as const,
      },
      review: { status: 'unreviewed' as const },
    };
    const verified = { state: 'verified' as const, verifiedBy: 'SYN', verifiedAt: '2026-12-21' };
    const set = new KnowledgeSet(
      'c'.repeat(64),
      'non-production',
      [
        {
          ...base15,
          id: 'geneg-syn',
          kind: 'gene-phenotype-map',
          gene: 'GENEG',
          hgncId: 'syn-hgnc-geneg',
          origin: 'cpic',
          phenotypes: ['Deficient', 'Normal'],
        },
        {
          ...base15,
          id: 'geneh-syn',
          kind: 'gene-phenotype-map',
          gene: 'GENEH',
          hgncId: 'syn-hgnc-geneh',
          origin: 'cpic',
          phenotypes: ['Positive', 'Negative'],
        },
      ],
      [
        // Aspirin-style dailyDose <= 1 g/day (cross-unit comparison with mg/day)
        {
          ...base15,
          id: 'drugdose-geneg',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugDose Ceiling',
          drug: 'drugdose',
          rxcui: 'syn-rxcui-drugdose',
          genes: ['GENEG'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEG: 'Deficient' },
              whenPredicates: { dailyDose: { max: 1, maxInclusive: true, unit: 'g/day' } },
              locator: { table: 'T1', row: 'Deficient <=1g/day' },
              verification: verified,
              strength: 'Moderate',
              recommendationText: 'Low-dose <= 1 g/day acceptable with monitoring.',
              origin: 'cpic',
            },
          ],
        },
        // Neuro-style treatmentHistory + therapyPhase + alternativesAvailable
        {
          ...base15,
          id: 'drugneuro-geneh',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugNeuro History and Alternatives',
          drug: 'drugneuro',
          rxcui: 'syn-rxcui-drugneuro',
          genes: ['GENEH'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEH: 'Positive' },
              whenPredicates: { treatmentHistory: 'naive', alternativesAvailable: true },
              locator: { table: 'T2', row: 'Pos Naive Alt' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Do not use; choose alternative.',
              origin: 'cpic',
            },
            {
              when: { GENEH: 'Positive' },
              whenPredicates: { treatmentHistory: 'naive', alternativesAvailable: false, therapyPhase: 'loading' },
              locator: { table: 'T2', row: 'Pos Naive NoAlt Loading' },
              verification: verified,
              strength: 'Moderate',
              recommendationText: 'No alternative available; reduce loading dose.',
              origin: 'cpic',
            },
            {
              when: { GENEH: 'Positive' },
              whenPredicates: { treatmentHistory: 'continuous-tolerated-gt-3m' },
              locator: { table: 'T2', row: 'Pos Tolerated >3m' },
              verification: verified,
              strength: 'Optional',
              recommendationText: 'Use with caution if tolerated >3 months.',
              origin: 'cpic',
            },
          ],
        },
        // Tricyclic-style doseIntent + ageYears
        {
          ...base15,
          id: 'drugtca-geneg',
          kind: 'guideline',
          guidelineVersion: '2026.2',
          title: 'DrugTCA Dose Intent',
          drug: 'drugtca',
          rxcui: 'syn-rxcui-drugtca',
          genes: ['GENEG'],
          supersedes: [],
          recommendations: [
            {
              when: { GENEG: 'Normal' },
              whenPredicates: { doseIntent: 'high-initial-dose', ageYears: { min: 18, minInclusive: true } },
              locator: { table: 'T3', row: 'Adult High Initial' },
              verification: verified,
              strength: 'Strong',
              recommendationText: 'Adult high-initial-dose protocol.',
              origin: 'cpic',
            },
            {
              when: { GENEG: 'Normal' },
              whenPredicates: { doseIntent: 'low-initial-dose', ageYears: { min: 18, minInclusive: true } },
              locator: { table: 'T3', row: 'Adult Low Initial' },
              verification: verified,
              strength: 'Optional',
              recommendationText: 'Adult low-initial-dose neuropathic protocol.',
              origin: 'cpic',
            },
          ],
        },
      ],
      [],
    );

    const defInput: GeneInput[] = [{ gene: 'GENEG', state: 'canonical', phenotype: 'Deficient', callSource: 'lab-report' }];
    // Cross-unit <= 1 g/day boundary: 325 mg/day, 1000 mg/day, 1 g/day match; 1001 mg/day, 1.001 g/day, missing fail closed
    expect(evaluate(set, defInput, { drugs: ['drugdose'], context: { dailyDose: { value: 325, unit: 'mg/day' } } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Low-dose <= 1 g/day acceptable with monitoring.',
    });
    expect(evaluate(set, defInput, { drugs: ['drugdose'], context: { dailyDose: { value: 1000, unit: 'mg/day' } } }).results[0]).toMatchObject({ outcome: 'shown' });
    expect(evaluate(set, defInput, { drugs: ['drugdose'], context: { dailyDose: { value: 1, unit: 'g/day' } } }).results[0]).toMatchObject({ outcome: 'shown' });
    expect(evaluate(set, defInput, { drugs: ['drugdose'], context: { dailyDose: { value: 1001, unit: 'mg/day' } } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'knowledge-gap',
      citation: null,
    });
    expect(evaluate(set, defInput, { drugs: ['drugdose'], context: { dailyDose: { value: 1.001, unit: 'g/day' } } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'knowledge-gap',
      citation: null,
    });
    expect(evaluate(set, defInput, { drugs: ['drugdose'] }).results[0]).toMatchObject({ outcome: 'held', reasonCode: 'clinical-context-required', citation: null });

    // Neuro treatmentHistory + alternativesAvailable + therapyPhase
    const posInput: GeneInput[] = [{ gene: 'GENEH', state: 'canonical', phenotype: 'Positive', callSource: 'lab-report' }];
    expect(evaluate(set, posInput, { drugs: ['drugneuro'], context: { treatmentHistory: 'naive', alternativesAvailable: true } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Do not use; choose alternative.',
    });
    expect(
      evaluate(set, posInput, { drugs: ['drugneuro'], context: { treatmentHistory: 'naive', alternativesAvailable: false, therapyPhase: 'loading' } }).results[0],
    ).toMatchObject({ outcome: 'shown', recommendationText: 'No alternative available; reduce loading dose.' });
    expect(evaluate(set, posInput, { drugs: ['drugneuro'], context: { treatmentHistory: 'continuous-tolerated-gt-3m' } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Use with caution if tolerated >3 months.',
    });
    // Missing alternativesAvailable or missing therapyPhase -> clinical-context-required; interrupted-or-prior-reaction (no row) -> knowledge-gap
    expect(evaluate(set, posInput, { drugs: ['drugneuro'], context: { treatmentHistory: 'naive' } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'clinical-context-required',
      citation: null,
    });
    expect(evaluate(set, posInput, { drugs: ['drugneuro'], context: { treatmentHistory: 'naive', alternativesAvailable: false } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'clinical-context-required',
      citation: null,
    });
    expect(evaluate(set, posInput, { drugs: ['drugneuro'], context: { treatmentHistory: 'interrupted-or-prior-reaction' } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'knowledge-gap',
      citation: null,
    });

    // Tricyclic doseIntent + ageYears
    const nmInput: GeneInput[] = [{ gene: 'GENEG', state: 'canonical', phenotype: 'Normal', callSource: 'lab-report' }];
    expect(evaluate(set, nmInput, { drugs: ['drugtca'], context: { doseIntent: 'high-initial-dose', ageYears: 18 } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Adult high-initial-dose protocol.',
    });
    expect(evaluate(set, nmInput, { drugs: ['drugtca'], context: { doseIntent: 'low-initial-dose', ageYears: 45 } }).results[0]).toMatchObject({
      outcome: 'shown',
      recommendationText: 'Adult low-initial-dose neuropathic protocol.',
    });
    expect(evaluate(set, nmInput, { drugs: ['drugtca'], context: { doseIntent: 'high-initial-dose', ageYears: 17.9 } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'knowledge-gap',
      citation: null,
    });
    expect(evaluate(set, nmInput, { drugs: ['drugtca'], context: { ageYears: 45 } }).results[0]).toMatchObject({
      outcome: 'held',
      reasonCode: 'clinical-context-required',
      citation: null,
    });
  });
});
