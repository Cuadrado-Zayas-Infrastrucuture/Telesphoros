import { describe, expect, it } from 'vitest';
import {
  CALLER_REASON_CODES,
  canonicalDiplotype,
  drugResultSchema,
  evaluationContextSchema,
  evaluationOptionsSchema,
  geneInputSchema,
  geneMapFileSchema,
  geneModifierListFileSchema,
  geneStateResultSchema,
  guidelineFileSchema,
  hasAtMostThreeDecimals,
  hasAtMostTwoDecimals,
  isRxcuiForm,
  knowledgeFileSchema,
  OUTCOMES,
  parseCopyNumberAllele,
  REASON_CODES,
  REASON_MESSAGES,
  REASON_OUTCOME,
  REASON_PRECEDENCE,
  resolveDiplotypeAlleles,
  RETIRED_REASON_CODES,
  REVIEWER_ACTIONS,
  signableKnowledgeFileSchema,
  splitDiplotype,
  toDailyDoseMgThousandths,
  toHundredths,
  toThousandths,
} from './index';
import * as everyExport from './index';

const base = {
  schemaVersion: '1.2',
  synthetic: true,
  provenance: {
    source: 'SYNTHETIC TEST FIXTURE',
    sourceUrl: 'https://example.invalid/synthetic',
    retrievedAt: '2026-01-01',
    sourceVersion: 'test',
    license: 'proprietary',
    redistribution: 'restricted',
  },
  review: { status: 'unreviewed' },
} as const;

const makeAlleles = () => [
  { name: '*1', function: 'Normal function', activityValue: 1 },
  { name: '*2', function: 'No function', activityValue: 0 },
  { name: '*3', function: 'Decreased function', activityValue: 0.5 },
];

const functionPairMap = () => ({
  ...base,
  id: 'genea',
  kind: 'gene-phenotype-map',
  gene: 'GENEA',
  alleles: makeAlleles(),
  phenotypes: ['Normal', 'Intermediate', 'Poor'],
  method: {
    type: 'function-pair',
    rows: [
      { functions: ['Normal function', 'Normal function'], phenotype: 'Normal' },
      { functions: ['Normal function', 'No function'], phenotype: 'Intermediate' },
      { functions: ['No function', 'No function'], phenotype: 'Poor' },
    ],
  },
});

const activityMap = (ranges: unknown[]) => ({
  ...functionPairMap(),
  id: 'geneb',
  gene: 'GENEB',
  phenotypes: ['Low', 'High'],
  method: { type: 'activity-score', ranges },
});

const cell = (when: Record<string, string>, over: Record<string, unknown> = {}) => ({
  when,
  locator: { table: 'Table 1', row: 'Row', column: 'Column' },
  verification: { state: 'verified', verifiedBy: 'SYNTHETIC TEST', verifiedAt: '2026-01-02' },
  strength: 'Strong',
  recommendationText: 'Synthetic text.',
  ...over,
});

const guideline = () => ({
  ...base,
  id: 'drugx-genea',
  kind: 'guideline',
  guidelineVersion: '2024.1',
  title: 'Synthetic drugx guideline',
  drug: 'drugx',
  genes: ['GENEA'],
  supersedes: [] as string[],
  recommendations: [cell({ GENEA: 'Normal' })],
});

const combined = () => ({
  ...guideline(),
  id: 'drugx-genea-geneb',
  genes: ['GENEA', 'GENEB'],
  supersedes: ['drugx-genea'],
  recommendations: [cell({ GENEA: 'Normal', GENEB: 'Fast' }), cell({ GENEA: 'Normal', GENEB: 'Slow' })],
});

const issuesOf = (schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { message: string; path: PropertyKey[] }[] } } }, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? [];

describe('diplotype helpers', () => {
  it('splits only "a/b"', () => {
    expect(splitDiplotype('*1/*2')).toEqual(['*1', '*2']);
    for (const bad of ['', '*1', '*1/', '/*2', '*1/*2/*3', '*1|*2', ' *1/*2', '*1/*2 ', '*1 /*2']) {
      expect(splitDiplotype(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });
  it('gives one spelling regardless of order, and rejects unknown alleles', () => {
    expect(canonicalDiplotype(['*1', '*2', '*3'], '*3/*1')).toBe('*1/*3');
    expect(canonicalDiplotype(['*1', '*2', '*3'], '*1/*3')).toBe('*1/*3');
    expect(canonicalDiplotype(['*1', '*2', '*3'], '*1/*9')).toBeUndefined();
  });
  it('compares activity scores in whole hundredths', () => {
    expect(toHundredths(0.1) + toHundredths(0.2)).toBe(toHundredths(0.3));
    expect(hasAtMostTwoDecimals(0.25)).toBe(true);
    expect(hasAtMostTwoDecimals(0.255)).toBe(false);
    expect(hasAtMostTwoDecimals(Number.NaN)).toBe(false);
  });
});

describe('vocabulary (frozen: see docs/design/outcomes-and-reason-codes.md)', () => {
  it('every reason code has an outcome, a plain meaning and a reviewer action entry, with no placeholder or value in any text', () => {
    for (const code of REASON_CODES) {
      expect(OUTCOMES).toContain(REASON_OUTCOME[code]);
      expect(REASON_MESSAGES[code]).toBeTruthy();
      expect(REASON_MESSAGES[code]).not.toMatch(/[{}$%]|\*\d/);
      expect(code in REVIEWER_ACTIONS, code).toBe(true);
      const action = REVIEWER_ACTIONS[code];
      if (action !== null) expect(action).not.toMatch(/[{}$%]/);
    }
  });

  it('the held and abstained codes are all in the precedence list, and nothing else is', () => {
    const needsPrecedence = REASON_CODES.filter((code) => REASON_OUTCOME[code] === 'held' || REASON_OUTCOME[code] === 'abstained');
    // out-of-review-scope, cell-disputed, knowledge-gap and clinical-context-required belong to a CELL or guideline scope, not to a gene, so they never compete with gene problems.
    const cellLevel = ['out-of-review-scope', 'cell-disputed', 'knowledge-gap', 'clinical-context-required'];
    expect([...REASON_PRECEDENCE].sort()).toEqual(needsPrecedence.filter((c) => !cellLevel.includes(c)).sort());
    expect(REASON_PRECEDENCE[REASON_PRECEDENCE.length - 1]).toBe('association-abstained'); // holds win over abstention
  });

  it('every retired 5A code maps to a current code, or to nothing if its feature was dropped', () => {
    for (const [oldCode, target] of Object.entries(RETIRED_REASON_CODES)) {
      expect(oldCode).toMatch(/^[A-Z_]+$/);
      if (target !== null) expect(REASON_CODES).toContain(target);
    }
    expect(Object.keys(RETIRED_REASON_CODES)).toHaveLength(11); // the whole 5A vocabulary, none forgotten
  });

  it('maps each retired 5A code to exactly the code the spec names (docs/design/outcomes-and-reason-codes.md)', () => {
    expect(RETIRED_REASON_CODES).toEqual({
      CONFLICTING_CALLS: 'duplicate-gene-conflict',
      GENE_NOT_IN_REPORT: 'gene-absent',
      NO_MATCHING_GUIDELINE: 'no-guideline-for-drug',
      PHENOTYPE_NOT_IN_GUIDELINE: 'no-published-recommendation',
      MALFORMED_DIPLOTYPE: 'malformed-diplotype',
      ALLELE_NOT_IN_DEFINITIONS: 'allele-not-in-definitions',
      NO_PHENOTYPE_MAPPING: 'no-phenotype-mapping',
      NO_GENE_DEFINITION: 'no-gene-definition',
      UNPHASED_VCF: null,
      STRUCTURAL_VARIANT: null,
      MULTIALLELIC_SITE: null,
    });
  });

  it('each reason code belongs to the outcome the spec gives it', () => {
    expect(REASON_OUTCOME).toEqual({
      'duplicate-gene-conflict': 'held',
      'duplicate-identical': 'held',
      'sentinel-literal-in-source': 'held',
      'other-gene-unresolved': 'held',
      'out-of-review-scope': 'held',
      'cell-disputed': 'held',
      'gene-absent': 'held',
      'malformed-diplotype': 'held',
      'allele-not-in-definitions': 'held',
      'no-phenotype-mapping': 'held',
      'no-gene-definition': 'held',
      'knowledge-gap': 'held',
      'clinical-context-required': 'held',
      'association-abstained': 'abstained',
      'no-published-recommendation': 'no-published-recommendation',
      'no-guideline-for-drug': 'no-guideline',
    });
  });

  it('a reviewer can only be pointed at "nothing to do" where nothing can be done', () => {
    expect(REVIEWER_ACTIONS['out-of-review-scope']).toBeNull();
    expect(REVIEWER_ACTIONS['no-guideline-for-drug']).toBeNull();
    expect(REVIEWER_ACTIONS['no-published-recommendation']).toBeNull();
    expect(REVIEWER_ACTIONS['gene-absent']).toBeTruthy();
  });

  it('the caller may attach only the four reasons the adapter can know (the amendment of 2026-10-08 added the two duplicate codes)', () => {
    expect([...CALLER_REASON_CODES].sort()).toEqual(['association-abstained', 'duplicate-gene-conflict', 'duplicate-identical', 'other-gene-unresolved']);
  });
});

describe('gene input', () => {
  it('accepts the four states', () => {
    for (const input of [
      { gene: 'GENEA', state: 'canonical', phenotype: 'Normal' },
      { gene: 'GENEA', state: 'diplotype', diplotype: '*1/*2' },
      { gene: 'GENEA', state: 'null' },
      { gene: 'GENEA', state: 'unresolved', reasonCode: 'other-gene-unresolved' },
    ])
      expect(geneInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(true);
  });

  it('refuses a reason only the engine may decide, extra keys, missing values and lower-case genes', () => {
    for (const input of [
      { gene: 'GENEA', state: 'unresolved', reasonCode: 'gene-absent' },
      { gene: 'GENEA', state: 'unresolved', reasonCode: 'cell-disputed' },
      { gene: 'GENEA', state: 'unresolved' },
      { gene: 'GENEA', state: 'canonical' },
      { gene: 'GENEA', state: 'null', phenotype: 'Normal' },
      { gene: 'GENEA', state: 'canonical', phenotype: 'Normal', extra: 1 },
      { gene: 'genea', state: 'canonical', phenotype: 'Normal' },
      { gene: 'GENEA', state: 'absent' },
    ])
      expect(geneInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
  });

  it('accepts a call source on every state, and still accepts the same inputs without one (evaluations stored before the field existed)', () => {
    for (const input of [
      { gene: 'GENEA', state: 'canonical', phenotype: 'Normal' },
      { gene: 'GENEA', state: 'diplotype', diplotype: '*1/*2' },
      { gene: 'GENEA', state: 'null' },
      { gene: 'GENEA', state: 'unresolved', reasonCode: 'other-gene-unresolved' },
    ]) {
      expect(geneInputSchema.safeParse({ ...input, callSource: 'lab-report' }).success, JSON.stringify(input)).toBe(true);
      expect(geneInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(true);
    }
  });

  it('refuses a call source it does not know (an external caller is added deliberately, with its own slice), whatever the case or spelling', () => {
    for (const callSource of ['pharmcat', 'LAB-REPORT', 'lab_report', '', 'lab-report ', null, 1, ['lab-report']]) {
      expect(geneInputSchema.safeParse({ gene: 'GENEA', state: 'null', callSource }).success, JSON.stringify(callSource)).toBe(false);
    }
  });

  it('accepts any diplotype text up to 100 characters (including empty) so one bad value is reported per gene instead of aborting the whole report', () => {
    expect(geneInputSchema.safeParse({ gene: 'GENEA', state: 'diplotype', diplotype: '' }).success).toBe(true);
    expect(geneInputSchema.safeParse({ gene: 'GENEA', state: 'diplotype', diplotype: 'x'.repeat(100) }).success).toBe(true);
    expect(geneInputSchema.safeParse({ gene: 'GENEA', state: 'diplotype', diplotype: 'x'.repeat(101) }).success).toBe(false);
  });
});

describe('results', () => {
  const citation = { guidelineId: 'g', guidelineVersion: 'v', sourceUrl: 'https://example.invalid/x', locator: { table: 'T', row: 'R', column: null }, verification: 'verified' };
  const evidence = [{ gene: 'GENEA', state: 'canonical', phenotype: 'Normal', reasonCode: null }];
  const shown = { outcome: 'shown', drug: 'drugx', genes: ['GENEA'], geneStates: evidence, strength: 'Strong', citation, recommendationText: 'Text.', implication: null };

  it('a shown result carries its wording, strength and a full citation', () => {
    expect(drugResultSchema.safeParse(shown).success).toBe(true);
    for (const missing of ['citation', 'strength', 'recommendationText']) {
      const copy: Record<string, unknown> = { ...shown };
      delete copy[missing];
      expect(drugResultSchema.safeParse(copy).success, missing).toBe(false);
    }
  });

  it('a held or abstained result can NEVER carry guideline wording or strength', () => {
    const held = { outcome: 'held', drug: 'drugx', genes: ['GENEA'], geneStates: evidence, reasonCode: 'cell-disputed', citation };
    expect(drugResultSchema.safeParse(held).success).toBe(true);
    for (const extra of [{ recommendationText: 'Text.' }, { strength: 'Strong' }, { implication: 'x' }]) {
      expect(drugResultSchema.safeParse({ ...held, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    const abstained = { outcome: 'abstained', drug: 'drugx', genes: ['GENEA'], geneStates: evidence, reasonCode: 'association-abstained' };
    expect(drugResultSchema.safeParse(abstained).success).toBe(true);
    expect(drugResultSchema.safeParse({ ...abstained, citation }).success).toBe(false);
    expect(drugResultSchema.safeParse({ ...abstained, reasonCode: 'gene-absent' }).success).toBe(false);
  });

  it('the five outcomes accept only their own reason codes', () => {
    const noRec = {
      outcome: 'no-published-recommendation',
      drug: 'drugx',
      genes: ['GENEA'],
      geneStates: evidence,
      reasonCode: 'no-published-recommendation',
      citation: null,
      strength: null,
      recommendationText: null,
      implication: null,
    };
    expect(drugResultSchema.safeParse(noRec).success).toBe(true);
    expect(drugResultSchema.safeParse({ ...noRec, reasonCode: 'gene-absent' }).success).toBe(false);
    const none = { outcome: 'no-guideline', drug: 'drugz', genes: [], geneStates: [], reasonCode: 'no-guideline-for-drug' };
    expect(drugResultSchema.safeParse(none).success).toBe(true);
    expect(drugResultSchema.safeParse({ ...none, genes: ['GENEA'] }).success).toBe(false);
  });

  it('a gene state is either canonical with a phenotype, or one of three problems with a reason', () => {
    expect(geneStateResultSchema.safeParse({ gene: 'GENEA', state: 'canonical', phenotype: 'Normal', diplotype: null, activityScore: null, reasonCode: null }).success).toBe(true);
    expect(geneStateResultSchema.safeParse({ gene: 'GENEA', state: 'absent', phenotype: null, diplotype: null, activityScore: null, reasonCode: 'gene-absent' }).success).toBe(
      true,
    );
    expect(geneStateResultSchema.safeParse({ gene: 'GENEA', state: 'absent', phenotype: null, diplotype: null, activityScore: null, reasonCode: null }).success).toBe(false);
    expect(
      geneStateResultSchema.safeParse({ gene: 'GENEA', state: 'canonical', phenotype: 'Normal', diplotype: null, activityScore: null, reasonCode: 'gene-absent' }).success,
    ).toBe(false);
  });
});

describe('gene map file', () => {
  it('accepts a valid function-pair map and a valid activity-score map', () => {
    expect(geneMapFileSchema.safeParse(functionPairMap()).success).toBe(true);
    expect(
      geneMapFileSchema.safeParse(
        activityMap([
          { min: 0, minInclusive: true, max: 0.5, maxInclusive: false, phenotype: 'Low' },
          { min: 0.5, minInclusive: true, max: 2, maxInclusive: true, phenotype: 'High' },
        ]),
      ).success,
    ).toBe(true);
  });

  it('rejects overlapping activity ranges, including a shared edge both ranges include', () => {
    const both = activityMap([
      { min: 0, minInclusive: true, max: 0.5, maxInclusive: true, phenotype: 'Low' },
      { min: 0.5, minInclusive: true, max: 2, maxInclusive: true, phenotype: 'High' },
    ]);
    expect(issuesOf(geneMapFileSchema, both).join('|')).toContain('overlaps');
    const contained = activityMap([
      { min: 0, minInclusive: true, max: 2, maxInclusive: true, phenotype: 'Low' },
      { min: 0.5, minInclusive: true, max: 1, maxInclusive: true, phenotype: 'High' },
    ]);
    expect(issuesOf(geneMapFileSchema, contained).join('|')).toContain('overlaps');
  });

  it('rejects an empty range and a missing activity value', () => {
    expect(issuesOf(geneMapFileSchema, activityMap([{ min: 1, minInclusive: false, max: 1, maxInclusive: true, phenotype: 'Low' }])).join('|')).toContain('empty');
    const noValue = activityMap([{ min: 0, minInclusive: true, max: 2, maxInclusive: true, phenotype: 'Low' }]);
    delete (noValue.alleles[1] as { activityValue?: number }).activityValue;
    expect(issuesOf(geneMapFileSchema, noValue).join('|')).toContain('activityValue');
  });

  it('rejects a phenotype outside the declared list, unknown functions and duplicate rows', () => {
    const wrongPhenotype = functionPairMap();
    wrongPhenotype.method.rows[0]!.phenotype = 'Ultra';
    expect(issuesOf(geneMapFileSchema, wrongPhenotype).join('|')).toContain('not in the phenotypes list');

    const wrongFunction = functionPairMap();
    wrongFunction.method.rows[0]!.functions = ['Normal function', 'Imaginary function'];
    expect(issuesOf(geneMapFileSchema, wrongFunction).join('|')).toContain('No allele has this function');

    const duplicate = functionPairMap();
    duplicate.method.rows.push({ functions: ['No function', 'Normal function'], phenotype: 'Poor' });
    expect(issuesOf(geneMapFileSchema, duplicate).join('|')).toContain('more than once');
  });

  it('rejects duplicate alleles and a diplotype-table with unknown or repeated diplotypes', () => {
    const duplicateAllele = functionPairMap();
    duplicateAllele.alleles.push({ ...duplicateAllele.alleles[0]! });
    expect(issuesOf(geneMapFileSchema, duplicateAllele).join('|')).toContain('unique');

    const table = (rows: unknown[]) => ({ ...functionPairMap(), method: { type: 'diplotype-table', rows } });
    expect(geneMapFileSchema.safeParse(table([{ diplotype: '*1/*2', phenotype: 'Normal' }])).success).toBe(true);
    expect(issuesOf(geneMapFileSchema, table([{ diplotype: '*1/*9', phenotype: 'Normal' }])).join('|')).toContain('two known alleles');
    expect(
      issuesOf(
        geneMapFileSchema,
        table([
          { diplotype: '*1/*2', phenotype: 'Normal' },
          { diplotype: '*2/*1', phenotype: 'Poor' },
        ]),
      ).join('|'),
    ).toContain('more than once');
  });

  it('rejects activity values with more than two decimals and unknown keys', () => {
    const fine = functionPairMap();
    fine.alleles[0] = { ...fine.alleles[0]!, activityValue: 0.255 };
    expect(geneMapFileSchema.safeParse(fine).success).toBe(false);
    expect(geneMapFileSchema.safeParse({ ...functionPairMap(), surprise: true }).success).toBe(false);
  });
});

describe('gene map file: phenotype-only genes', () => {
  const phenotypeOnly = () => ({ ...base, id: 'genee', kind: 'gene-phenotype-map', gene: 'GENEE', phenotypes: ['Fast', 'Slow'] });

  it('a gene a lab reports as a phenotype needs no alleles or method', () => {
    expect(geneMapFileSchema.safeParse(phenotypeOnly()).success).toBe(true);
  });

  it('but alleles and method come together or not at all, and phenotypes must still be unique', () => {
    const onlyAlleles = { ...phenotypeOnly(), alleles: makeAlleles() };
    expect(issuesOf(geneMapFileSchema, onlyAlleles).join('|')).toContain('both alleles and method');
    const { alleles: _a, ...noAlleles } = functionPairMap();
    void _a;
    expect(issuesOf(geneMapFileSchema, noAlleles).join('|')).toContain('both alleles and method');
    expect(issuesOf(geneMapFileSchema, { ...phenotypeOnly(), phenotypes: ['Fast', 'Fast'] }).join('|')).toContain('unique');
  });
});

describe('guideline file', () => {
  it('accepts a single-gene guideline and a combined (multi-gene) one', () => {
    expect(guidelineFileSchema.safeParse(guideline()).success).toBe(true);
    expect(guidelineFileSchema.safeParse(combined()).success).toBe(true);
  });

  it('a cell must name a phenotype for exactly the guideline’s genes', () => {
    for (const when of [{}, { GENEA: 'Normal', GENEB: 'Fast' }, { GENEB: 'Fast' }] as Record<string, string>[]) {
      const file = guideline();
      file.recommendations = [cell(when)];
      expect(issuesOf(guidelineFileSchema, file).join('|'), JSON.stringify(when)).toContain('exactly this guideline');
    }
    const two = combined();
    two.recommendations = [cell({ GENEA: 'Normal' })];
    expect(issuesOf(guidelineFileSchema, two).join('|')).toContain('exactly this guideline');
  });

  it('refuses the same combination of phenotypes twice, however the keys are ordered', () => {
    const file = combined();
    file.recommendations = [cell({ GENEA: 'Normal', GENEB: 'Fast' }), cell({ GENEB: 'Fast', GENEA: 'Normal' })];
    expect(issuesOf(guidelineFileSchema, file).join('|')).toContain('more than once');
  });

  it('refuses duplicate genes, a guideline that supersedes itself, and duplicate superseded ids', () => {
    expect(issuesOf(guidelineFileSchema, { ...combined(), genes: ['GENEA', 'GENEA'] }).join('|')).toContain('Genes must be unique');
    expect(issuesOf(guidelineFileSchema, { ...combined(), supersedes: ['drugx-genea-geneb'] }).join('|')).toContain('supersede itself');
    expect(issuesOf(guidelineFileSchema, { ...combined(), supersedes: ['a', 'a'] }).join('|')).toContain('Ids must be unique');
  });

  it('every cell needs a locator and a verification state, and each state needs what it implies', () => {
    for (const missing of ['locator', 'verification', 'strength', 'recommendationText']) {
      const file = guideline();
      delete (file.recommendations[0] as Record<string, unknown>)[missing];
      expect(guidelineFileSchema.safeParse(file).success, missing).toBe(false);
    }
    const withState = (verification: unknown) => {
      const file = guideline();
      file.recommendations = [cell({ GENEA: 'Normal' }, { verification })];
      return guidelineFileSchema.safeParse(file).success;
    };
    expect(withState({ state: 'unverified' })).toBe(true);
    expect(withState({ state: 'verified', verifiedBy: 'A. Reviewer', verifiedAt: '2026-02-01' })).toBe(true);
    expect(withState({ state: 'disputed', note: 'Position differs between sources.' })).toBe(true);
    expect(withState({ state: 'verified' })).toBe(false); // who and when are required
    expect(withState({ state: 'disputed' })).toBe(false); // a dispute must say what is disputed
    expect(withState({ state: 'unverified', verifiedBy: 'A. Reviewer' })).toBe(false);
    expect(withState({ state: 'green' })).toBe(false);
    expect(withState(undefined)).toBe(false);
  });

  it('a locator may omit the column (single-gene table) but not the table or row', () => {
    const withLocator = (locator: unknown) => {
      const file = guideline();
      file.recommendations = [cell({ GENEA: 'Normal' }, { locator })];
      return guidelineFileSchema.safeParse(file).success;
    };
    expect(withLocator({ table: 'T', row: 'R' })).toBe(true);
    expect(withLocator({ table: 'T' })).toBe(false);
    expect(withLocator({ row: 'R' })).toBe(false);
  });

  it('refuses bad strengths and drug names, and keeps line breaks and tabs in wording but refuses other control characters', () => {
    const strength = guideline();
    (strength.recommendations[0] as { strength: string }).strength = 'Very strong';
    expect(guidelineFileSchema.safeParse(strength).success).toBe(false);
    for (const drug of ['Drugx', ' drugx', 'drugx ', 'drug_x', '']) {
      expect(guidelineFileSchema.safeParse({ ...guideline(), drug }).success, JSON.stringify(drug)).toBe(false);
    }
    const withBreaks = guideline();
    withBreaks.recommendations = [cell({ GENEA: 'Normal' }, { recommendationText: 'Line one.\n\tLine two.' })];
    expect(guidelineFileSchema.safeParse(withBreaks).success).toBe(true);
    const withEscape = guideline();
    withEscape.recommendations = [cell({ GENEA: 'Normal' }, { recommendationText: 'Bad \u001b[31m text' })];
    expect(guidelineFileSchema.safeParse(withEscape).success).toBe(false);
  });
});

describe('license and redistribution', () => {
  const signed = { status: 'reviewed', reviewedBy: 'A. Reviewer', reviewedAt: '2026-02-01', contentSha256: 'a'.repeat(64) } as const;
  const real = <T extends object>(file: T, provenance: Record<string, string> = {}) => ({
    ...file,
    synthetic: false,
    provenance: { ...base.provenance, ...provenance },
    review: signed,
  });
  const files = [
    ['guideline', guidelineFileSchema, guideline],
    ['gene map', geneMapFileSchema, functionPairMap],
  ] as const;

  it.each(files)('requires both fields on a %s, with no default', (_name, schema, make) => {
    for (const key of ['license', 'redistribution']) {
      // structuredClone: `make()` shares the `base.provenance` object, and deleting from it would leak into every later test
      const file = structuredClone(make()) as { provenance: Record<string, unknown> };
      delete file.provenance[key];
      expect(schema.safeParse(file).success, key).toBe(false);
    }
  });

  it.each(files)('accepts only the listed values on a %s', (_name, schema, make) => {
    expect(schema.safeParse({ ...make(), provenance: { ...base.provenance, license: 'MIT' } }).success).toBe(false);
    expect(schema.safeParse({ ...make(), provenance: { ...base.provenance, license: 'CC0-1.0' } }).success).toBe(false);
    expect(schema.safeParse({ ...make(), provenance: { ...base.provenance, redistribution: 'yes' } }).success).toBe(false);
    for (const license of ['cc0-1.0', 'cc-by-4.0', 'cc-by-sa-4.0', 'us-government-work', 'proprietary', 'unknown']) {
      expect(schema.safeParse({ ...make(), provenance: { ...base.provenance, license } }).success, license).toBe(true);
    }
  });

  it.each(files)('refuses a reviewed, non-synthetic %s whose license or redistribution is "unknown"', (_name, schema, make) => {
    // control: the same file with both stated is accepted
    expect(schema.safeParse(real(make(), { license: 'cc0-1.0', redistribution: 'allowed' })).success).toBe(true);
    for (const [field, message] of [
      ['license', 'must state its license'],
      ['redistribution', 'may be redistributed'],
    ] as const) {
      const result = schema.safeParse(real(make(), { license: 'cc0-1.0', redistribution: 'allowed', [field]: 'unknown' }));
      expect(result.success, field).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n')).toContain(message);
        expect(result.error.issues.some((issue) => issue.path.join('.') === `provenance.${field}`)).toBe(true);
      }
    }
  });

  it.each(files)('still allows "unknown" on a draft or a synthetic %s', (_name, schema, make) => {
    const unknown = { license: 'unknown', redistribution: 'unknown' };
    expect(schema.safeParse({ ...make(), synthetic: false, provenance: { ...base.provenance, ...unknown } }).success).toBe(true); // unreviewed draft
    expect(schema.safeParse({ ...make(), provenance: { ...base.provenance, ...unknown }, review: signed }).success).toBe(true); // synthetic
  });

  it.each(files)('refuses the previous schema version on a %s', (_name, schema, make) => {
    expect(schema.safeParse({ ...make(), schemaVersion: '1.1' }).success).toBe(false);
  });
});

describe('envelope', () => {
  it('requires an https source, a real date and the current schema version', () => {
    expect(guidelineFileSchema.safeParse({ ...guideline(), provenance: { ...base.provenance, sourceUrl: 'http://example.invalid/x' } }).success).toBe(false);
    expect(guidelineFileSchema.safeParse({ ...guideline(), provenance: { ...base.provenance, retrievedAt: '2026-13-40' } }).success).toBe(false);
    expect(guidelineFileSchema.safeParse({ ...guideline(), schemaVersion: '2.0' }).success).toBe(false);
  });
  it('every envelope field is required: a missing flag must not fall back to a default', () => {
    for (const key of ['schemaVersion', 'id', 'synthetic', 'provenance', 'review']) {
      const file = guideline() as Record<string, unknown>;
      delete file[key];
      expect(guidelineFileSchema.safeParse(file).success, key).toBe(false);
      const map = functionPairMap() as Record<string, unknown>;
      delete map[key];
      expect(geneMapFileSchema.safeParse(map).success, key).toBe(false);
    }
  });
  it('a reviewed file must say who, when, and carry a content hash', () => {
    const reviewed = { ...guideline(), review: { status: 'reviewed', reviewedBy: 'A. Reviewer', reviewedAt: '2026-02-01', contentSha256: 'a'.repeat(64) } };
    expect(guidelineFileSchema.safeParse(reviewed).success).toBe(true);
    expect(guidelineFileSchema.safeParse({ ...reviewed, review: { status: 'reviewed' } }).success).toBe(false);
    expect(guidelineFileSchema.safeParse({ ...reviewed, review: { ...reviewed.review, contentSha256: 'xyz' } }).success).toBe(false);
  });
  it('dispatches on kind', () => {
    expect(knowledgeFileSchema.safeParse(guideline()).success).toBe(true);
    expect(knowledgeFileSchema.safeParse(functionPairMap()).success).toBe(true);
    expect(knowledgeFileSchema.safeParse({ ...guideline(), kind: 'other' }).success).toBe(false);
  });
});

describe('schema 1.3 identifiers and origin (spec 033 K2)', () => {
  const signed = { status: 'reviewed', reviewedBy: 'A. Reviewer', reviewedAt: '2026-02-01', contentSha256: 'a'.repeat(64) } as const;
  // Real-form values chosen beyond any range the registries have assigned, so no test names a real drug or gene.
  const REAL = { rxcui: '999999999999', hgncId: 'HGNC:9999999', pharmvarVersion: '999.0.0' } as const;
  const SYN = { rxcui: 'syn-rxcui-drugx', hgncId: 'syn-hgnc-genea', pharmvarVersion: 'syn-pharmvar-1' } as const;

  const guideline13 = (over: Record<string, unknown> = {}) => ({
    ...guideline(),
    schemaVersion: '1.3',
    rxcui: SYN.rxcui,
    recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic' })],
    ...over,
  });
  const map13 = (over: Record<string, unknown> = {}) => ({
    ...functionPairMap(),
    schemaVersion: '1.3',
    hgncId: SYN.hgncId,
    origin: 'pharmvar',
    pharmvarVersion: SYN.pharmvarVersion,
    ...over,
  });
  const phenotypeOnly13 = (over: Record<string, unknown> = {}) => {
    const { alleles: _a, method: _m, pharmvarVersion: _p, ...rest } = map13();
    (void _a, void _m, void _p);
    return { ...rest, ...over };
  };
  const realFile = <T extends Record<string, unknown>>(file: T, over: Record<string, unknown>) => ({
    ...file,
    synthetic: false,
    provenance: { ...base.provenance, license: 'cc0-1.0', redistribution: 'allowed' },
    review: signed,
    ...over,
  });

  it('a 1.2 file parses to exactly its input, so its content hash cannot change', () => {
    for (const [schema, file] of [
      [guidelineFileSchema, guideline()],
      [geneMapFileSchema, functionPairMap()],
    ] as const) {
      const parsed = schema.safeParse(file);
      expect(parsed.success).toBe(true);
      expect(parsed.data).toStrictEqual(file);
    }
  });

  it('a 1.2 file may not carry any 1.3 field', () => {
    expect(issuesOf(guidelineFileSchema, { ...guideline(), rxcui: SYN.rxcui })).toContain('rxcui: Not part of schema 1.2: declare schemaVersion "1.3" to use it.');
    expect(issuesOf(guidelineFileSchema, { ...guideline(), recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic' })] })).toContain(
      'recommendations.0.origin: Not part of schema 1.2: declare schemaVersion "1.3" to use it.',
    );
    for (const field of ['hgncId', 'origin', 'pharmvarVersion'] as const) {
      expect(geneMapFileSchema.safeParse({ ...functionPairMap(), [field]: map13()[field] }).success, field).toBe(false);
    }
  });

  it('accepts a complete synthetic 1.3 guideline and gene maps', () => {
    expect(issuesOf(guidelineFileSchema, guideline13())).toEqual([]);
    expect(issuesOf(geneMapFileSchema, map13())).toEqual([]);
    expect(issuesOf(geneMapFileSchema, phenotypeOnly13())).toEqual([]);
  });

  it('a 1.3 guideline needs an RxCUI and an origin on every cell', () => {
    const { rxcui: _r, ...noRxcui } = guideline13();
    void _r;
    expect(issuesOf(guidelineFileSchema, noRxcui)).toContain('rxcui: Required from schema 1.3.');
    expect(issuesOf(guidelineFileSchema, guideline13({ recommendations: [cell({ GENEA: 'Normal' })] }))).toContain('recommendations.0.origin: Required from schema 1.3.');
    expect(guidelineFileSchema.safeParse(guideline13({ recommendations: [cell({ GENEA: 'Normal' }, { origin: 'clinpgx' })] })).success).toBe(false);
  });

  it('a 1.3 gene map needs an HGNC id and an origin, and a PharmVar release exactly when it lists alleles', () => {
    for (const field of ['hgncId', 'origin'] as const) {
      const file = map13() as Record<string, unknown>;
      delete file[field];
      expect(issuesOf(geneMapFileSchema, file), field).toContain(`${field}: Required from schema 1.3.`);
    }
    const { pharmvarVersion: _p, ...noRelease } = map13();
    void _p;
    expect(issuesOf(geneMapFileSchema, noRelease)).toContain('pharmvarVersion: Give pharmvarVersion exactly when the map lists alleles.');
    expect(issuesOf(geneMapFileSchema, phenotypeOnly13({ pharmvarVersion: SYN.pharmvarVersion }))).toContain(
      'pharmvarVersion: Give pharmvarVersion exactly when the map lists alleles.',
    );
  });

  it('refuses malformed identifiers', () => {
    for (const rxcui of ['', '0123', 'RxNorm:2670', 'syn-rxcui-', 'syn-rxcui-DRUGX', '12 34']) {
      expect(guidelineFileSchema.safeParse(guideline13({ rxcui })).success, rxcui).toBe(false);
    }
    for (const hgncId of ['', 'HGNC:', 'HGNC:0', 'hgnc:12', '2625', 'syn-hgnc-']) {
      expect(geneMapFileSchema.safeParse(map13({ hgncId })).success, hgncId).toBe(false);
    }
    for (const pharmvarVersion of ['', '6', 'v6.2', '6.2.1.4', 'syn-pharmvar-']) {
      expect(geneMapFileSchema.safeParse(map13({ pharmvarVersion })).success, pharmvarVersion).toBe(false);
    }
  });

  it('a synthetic file must use invented "syn-" identifiers, never real-form ones (D1)', () => {
    expect(issuesOf(guidelineFileSchema, guideline13({ rxcui: REAL.rxcui }))).toContain('rxcui: A synthetic file must use an invented "syn-" rxcui, never a real-form one.');
    expect(issuesOf(geneMapFileSchema, map13({ hgncId: REAL.hgncId }))).toContain('hgncId: A synthetic file must use an invented "syn-" hgncId, never a real-form one.');
    expect(issuesOf(geneMapFileSchema, map13({ pharmvarVersion: REAL.pharmvarVersion }))).toContain(
      'pharmvarVersion: A synthetic file must use an invented "syn-" pharmvarVersion, never a real-form one.',
    );
  });

  it('a non-synthetic file must use real-form identifiers, never invented ones (D1)', () => {
    // control: real forms are accepted on a reviewed, non-synthetic file
    expect(issuesOf(guidelineFileSchema, realFile(guideline13(), { rxcui: REAL.rxcui }))).toEqual([]);
    expect(issuesOf(geneMapFileSchema, realFile(map13(), { hgncId: REAL.hgncId, pharmvarVersion: REAL.pharmvarVersion }))).toEqual([]);
    expect(issuesOf(guidelineFileSchema, realFile(guideline13(), {}))).toContain('rxcui: A non-synthetic file must use a real rxcui, not an invented "syn-" one.');
    expect(issuesOf(geneMapFileSchema, realFile(map13(), { pharmvarVersion: REAL.pharmvarVersion }))).toContain(
      'hgncId: A non-synthetic file must use a real hgncId, not an invented "syn-" one.',
    );
  });

  it('refuses a reviewed, non-synthetic file whose origin is "unknown" (K2-3)', () => {
    const unknownCell = realFile(guideline13(), { rxcui: REAL.rxcui, recommendations: [cell({ GENEA: 'Normal' }, { origin: 'unknown' })] });
    expect(issuesOf(guidelineFileSchema, unknownCell)).toContain('recommendations.0.origin: A reviewed file must state the origin of its content (not "unknown").');
    const unknownMap = realFile(map13(), { hgncId: REAL.hgncId, pharmvarVersion: REAL.pharmvarVersion, origin: 'unknown' });
    expect(issuesOf(geneMapFileSchema, unknownMap)).toContain('origin: A reviewed file must state the origin of its content (not "unknown").');
    // every stated origin is accepted
    for (const origin of ['cpic', 'pharmgkb', 'pharmvar']) {
      expect(guidelineFileSchema.safeParse({ ...unknownCell, recommendations: [cell({ GENEA: 'Normal' }, { origin })] }).success, origin).toBe(true);
    }
  });

  it.each(['dpwg', 'fda'])('accepts origin %s in schema 1.4 only (spec 054)', (origin) => {
    const refusal = 'Not part of schema 1.2 or 1.3: declare schemaVersion "1.4" to use it.';
    const guidelineFile = realFile(guideline13(), { rxcui: REAL.rxcui, recommendations: [cell({ GENEA: 'Normal' }, { origin })] });
    expect(issuesOf(guidelineFileSchema, guidelineFile)).toEqual([`recommendations.0.origin: ${refusal}`]);
    expect(issuesOf(guidelineFileSchema, { ...guidelineFile, schemaVersion: '1.4' })).toEqual([]);
    const mapFile = realFile(map13(), { hgncId: REAL.hgncId, pharmvarVersion: REAL.pharmvarVersion, origin });
    expect(issuesOf(geneMapFileSchema, mapFile)).toEqual([`origin: ${refusal}`]);
    expect(issuesOf(geneMapFileSchema, { ...mapFile, schemaVersion: '1.4' })).toEqual([]);
  });

  it('still allows "unknown" origin on a draft or a synthetic file', () => {
    const unknownCells = [cell({ GENEA: 'Normal' }, { origin: 'unknown' })];
    expect(guidelineFileSchema.safeParse(guideline13({ recommendations: unknownCells })).success).toBe(true); // synthetic
    expect(guidelineFileSchema.safeParse({ ...realFile(guideline13(), { rxcui: REAL.rxcui, recommendations: unknownCells }), review: { status: 'unreviewed' } }).success).toBe(
      true,
    ); // draft
  });
});

describe('review signatures (audit CLIN-01)', () => {
  const signed = { status: 'reviewed', reviewedBy: 'A. Reviewer', reviewedAt: '2026-02-01', contentSha256: 'a'.repeat(64) } as const;
  const signature = (keyId: string, over: Record<string, unknown> = {}) => ({ keyId, algorithm: 'ecdsa-p256-sha256', signature: 'MEUCIQ' + 'A'.repeat(90) + '==', ...over });
  const real13 = (review: Record<string, unknown>) => ({
    ...guideline(),
    schemaVersion: '1.3',
    rxcui: '999999999999',
    synthetic: false,
    provenance: { ...base.provenance, license: 'cc0-1.0', redistribution: 'allowed' },
    recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic' })],
    review,
  });

  it('a reviewed 1.3 file may carry signatures, and parses to exactly its input', () => {
    const file = real13({ ...signed, signatures: [signature('signer-a'), signature('signer-b')] });
    const parsed = guidelineFileSchema.safeParse(file);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data).toStrictEqual(file);
  });

  it('a 1.2 file may not carry signatures, and an unreviewed file has nothing to sign', () => {
    expect(issuesOf(guidelineFileSchema, { ...guideline(), review: { ...signed, signatures: [signature('signer-a')] } })).toContain(
      'review.signatures: Not part of schema 1.2: declare schemaVersion "1.3" to use it.',
    );
    expect(guidelineFileSchema.safeParse(real13({ status: 'unreviewed', signatures: [signature('signer-a')] })).success).toBe(false);
  });

  // An ML-DSA-65 signature is 3309 bytes: 4412 base64 characters (post-quantum plan, slice B).
  const mlDsa = (keyId: string, over: Record<string, unknown> = {}) => ({ keyId, algorithm: 'ml-dsa-65', signature: 'A'.repeat(4411) + '=', ...over });

  it('accepts ML-DSA-65 signatures beside ECDSA ones, two per signer, up to eight', () => {
    const both = ['a', 'b', 'c', 'd'].flatMap((k) => [signature(`signer-${k}`), mlDsa(`signer-${k}`)]);
    const parsed = guidelineFileSchema.safeParse(real13({ ...signed, signatures: both }));
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.review).toStrictEqual({ ...signed, signatures: both });
  });

  it('refuses an unknown algorithm, a signature that is not base64, a bad key id, an empty list and more than eight', () => {
    for (const bad of [
      [signature('signer-a', { algorithm: 'rsa-sha256' })],
      [signature('signer-a', { signature: 'not base64!' })],
      [signature('Signer A')],
      [],
      ['a', 'b', 'c', 'd', 'e'].flatMap((k) => [signature(`signer-${k}`), mlDsa(`signer-${k}`)]).slice(0, 9),
      // Each algorithm has its own length: an ML-DSA entry with an ECDSA-sized signature, an ECDSA entry with an ML-DSA-sized one, one character short.
      [mlDsa('signer-a', { signature: 'MEUCIQ' + 'A'.repeat(90) + '==' })],
      [signature('signer-a', { signature: 'A'.repeat(4411) + '=' })],
      [mlDsa('signer-a', { signature: 'A'.repeat(4410) + '=' })],
    ]) {
      expect(guidelineFileSchema.safeParse(real13({ ...signed, signatures: bad })).success, JSON.stringify(bad).slice(0, 80)).toBe(false);
    }
  });
});

describe('cells a guideline marks as not covered (audit DATA-01)', () => {
  const combined13 = (over: Record<string, unknown> = {}) => ({
    ...combined(),
    schemaVersion: '1.3',
    rxcui: 'syn-rxcui-drugx',
    recommendations: combined().recommendations.map((row) => ({ ...row, origin: 'cpic' })),
    ...over,
  });
  const gap = (when: Record<string, string>, note = 'Not addressed by the published table.') => ({ when, note });

  it('a 1.3 guideline may sign a combination it has no cell for as not covered, and parses to exactly its input', () => {
    const file = combined13({ notCovered: [gap({ GENEA: 'Poor', GENEB: 'Slow' })] });
    const parsed = guidelineFileSchema.safeParse(file);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data).toStrictEqual(file);
  });

  it('a 1.2 guideline may not carry the marker', () => {
    expect(issuesOf(guidelineFileSchema, { ...combined(), notCovered: [gap({ GENEA: 'Poor', GENEB: 'Slow' })] })).toContain(
      'notCovered: Not part of schema 1.2: declare schemaVersion "1.3" to use it.',
    );
  });

  it("a marker names a phenotype for exactly the guideline's genes, once, and never a combination that has a cell", () => {
    expect(issuesOf(guidelineFileSchema, combined13({ notCovered: [gap({ GENEA: 'Poor' })] })).join('|')).toContain(
      'notCovered.0.when: A marker must give a phenotype for exactly',
    );
    const twice = combined13({ notCovered: [gap({ GENEA: 'Poor', GENEB: 'Slow' }), gap({ GENEB: 'Slow', GENEA: 'Poor' })] });
    expect(issuesOf(guidelineFileSchema, twice).join('|')).toContain('notCovered.1.when: This combination of phenotypes appears more than once.');
    const overlaps = combined13({ notCovered: [gap({ GENEA: 'Normal', GENEB: 'Fast' })] });
    expect(issuesOf(guidelineFileSchema, overlaps).join('|')).toContain('notCovered.0.when: This combination has a cell; it cannot also be marked not covered.');
  });

  it('a marker needs a note, and an empty list is refused rather than read as "complete"', () => {
    expect(guidelineFileSchema.safeParse(combined13({ notCovered: [{ when: { GENEA: 'Poor', GENEB: 'Slow' } }] })).success).toBe(false);
    expect(guidelineFileSchema.safeParse(combined13({ notCovered: [] })).success).toBe(false);
  });
});

describe('isRxcuiForm (spec 039)', () => {
  // Real-form values beyond any range RxNorm has assigned, as elsewhere in this file, so no test names a real drug.
  it('accepts an RxNorm id in the real form or the invented "syn-" form', () => {
    const accepted = ['990000000001', '999999999999', '9999999999999999', 'syn-rxcui-drugq', 'syn-rxcui-a', 'syn-rxcui-ingredient-r'];
    expect(accepted.filter((value) => !isRxcuiForm(value))).toEqual([]);
  });

  it('refuses anything else, with no trimming or case folding', () => {
    const refused = [
      '',
      '0',
      '0042',
      '99999999999999999',
      ' 990000000001',
      '990000000001 ',
      '990000000001\n',
      '9e11',
      'rxcui-990000000001',
      'syn-rxcui-',
      'syn-rxcui--x',
      'SYN-RXCUI-DRUGQ',
      'syn-rxcui-Drugq',
      'drugq',
      'HGNC:9999999',
      'syn-hgnc-genea',
    ];
    expect(refused.filter((value) => isRxcuiForm(value))).toEqual([]);
  });

  it('accepts exactly what a guideline may state as its RxNorm id', () => {
    const synthetic = { ...guideline(), schemaVersion: '1.3', recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic' })] };
    for (const value of ['990000000001', 'syn-rxcui-drugq', '0042', 'syn-rxcui-', 'drugq']) {
      const parses = [true, false].some((isSynthetic) => guidelineFileSchema.safeParse({ ...synthetic, synthetic: isSynthetic, rxcui: value }).success);
      expect({ value, accepted: isRxcuiForm(value) }).toEqual({ value, accepted: parses });
    }
  });

  it('keeps the identifier forms themselves private, so no consumer can change what the schema accepts', () => {
    expect(Object.keys(everyExport)).not.toContain('IDENTIFIER_FORMS');
  });
});

describe('gene modifier list (spec 045 N1)', () => {
  const entry = (overrides: Record<string, unknown> = {}) => ({
    ingredient: 'drugm',
    rxcui: 'syn-rxcui-drugm',
    gene: 'GENEA',
    hgncId: 'syn-hgnc-genea',
    effect: 'inhibitor',
    strength: 'strong',
    locator: { table: 'Synthetic Table 1', row: 'drugm' },
    ...overrides,
  });
  const list = (entries: unknown[] = [entry()]) => ({ ...base, schemaVersion: '1.3', id: 'syn-modifiers', kind: 'gene-modifier-list', origin: 'fda', entries });
  /** The same list as reviewed real content, with real-form test ids beyond any range RxNorm or HGNC has assigned. */
  const realList = (provenance: Record<string, string> = {}, origin = 'fda') => ({
    ...list([entry({ rxcui: '990000000101', hgncId: 'HGNC:9000101' })]),
    synthetic: false,
    origin,
    provenance: { ...base.provenance, license: 'us-government-work', redistribution: 'allowed', ...provenance },
    review: { status: 'reviewed', reviewedBy: 'Test Reviewer', reviewedAt: '2026-02-01', contentSha256: 'a'.repeat(64) },
  });
  const messages = (value: unknown) => {
    const result = geneModifierListFileSchema.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  };

  it('accepts a synthetic list, an entry without a row, and parses to exactly its input', () => {
    const file = list([entry(), entry({ gene: 'GENEB', hgncId: 'syn-hgnc-geneb', locator: { table: 'Synthetic Table 2' } })]);
    expect(geneModifierListFileSchema.parse(file)).toEqual(file);
  });

  it('is schema 1.3 only, and refuses an empty list', () => {
    expect(messages({ ...list(), schemaVersion: '1.2' }).join('\n')).toContain('schemaVersion');
    expect(messages(list([])).join('\n')).toContain('entries');
  });

  it('accepts only inhibitor or inducer, strong or moderate: a weak modifier cannot be listed (P-D4)', () => {
    for (const effect of ['inhibitor', 'inducer']) expect(messages(list([entry({ effect })])), effect).toEqual([]);
    for (const strength of ['strong', 'moderate']) expect(messages(list([entry({ strength })])), strength).toEqual([]);
    for (const effect of ['substrate', 'Inhibitor', '']) expect(messages(list([entry({ effect })])).join('\n'), effect).toContain('entries.0.effect');
    for (const strength of ['weak', 'Strong', '']) expect(messages(list([entry({ strength })])).join('\n'), strength).toContain('entries.0.strength');
  });

  it('needs every field of an entry and a table in its locator, and takes no other field', () => {
    for (const key of ['ingredient', 'rxcui', 'gene', 'hgncId', 'effect', 'strength', 'locator']) {
      const incomplete: Record<string, unknown> = entry();
      delete incomplete[key];
      expect(messages(list([incomplete])).length, key).toBeGreaterThan(0);
    }
    expect(messages(list([entry({ locator: { row: 'drugm' } })])).join('\n')).toContain('entries.0.locator.table');
    expect(messages(list([entry({ phenotype: 'Synthetic Poor' })])).length).toBeGreaterThan(0);
    expect(messages({ ...list(), recommendations: [] }).length).toBeGreaterThan(0);
  });

  it('lists an ingredient once per gene, and keeps one name per RxNorm id and one HGNC id per gene', () => {
    // control: one ingredient for two genes is two entries, and allowed
    expect(messages(list([entry(), entry({ gene: 'GENEB', hgncId: 'syn-hgnc-geneb' })]))).toEqual([]);
    expect(messages(list([entry(), entry({ strength: 'moderate' })]))).toEqual(['entries.1: This ingredient is already listed for this gene.']);
    expect(messages(list([entry(), entry({ ingredient: 'drugn', gene: 'GENEB', hgncId: 'syn-hgnc-geneb' })]))).toEqual([
      'entries.1.ingredient: This RxNorm id is listed under another ingredient name.',
    ]);
    expect(messages(list([entry(), entry({ ingredient: 'drugn', rxcui: 'syn-rxcui-drugn', hgncId: 'syn-hgnc-other' })]))).toEqual([
      'entries.1.hgncId: This gene is listed with another HGNC id.',
    ]);
    expect(messages(list([entry(), entry({ ingredient: 'drugn', rxcui: 'syn-rxcui-drugn', gene: 'GENEB' })]))).toEqual([
      'entries.1.gene: This HGNC id is listed under another gene.',
    ]);
  });

  it('a synthetic list must use "syn-" identifiers, and a real list real-form ones', () => {
    expect(messages(list([entry({ rxcui: '990000000101' })])).join('\n')).toContain('entries.0.rxcui: A synthetic file must use an invented "syn-" rxcui');
    expect(messages(list([entry({ hgncId: 'HGNC:9000101' })])).join('\n')).toContain('entries.0.hgncId: A synthetic file must use an invented "syn-" hgncId');
    expect(messages(realList())).toEqual([]);
    const invented = { ...realList(), entries: [entry()] };
    expect(messages(invented)).toEqual([
      'entries.0.rxcui: A non-synthetic file must use a real rxcui, not an invented "syn-" one.',
      'entries.0.hgncId: A non-synthetic file must use a real hgncId, not an invented "syn-" one.',
    ]);
  });

  it('a reviewed real list must state its licence, redistribution and origin; a draft or synthetic list need not', () => {
    expect(messages(realList({ license: 'unknown' })).join('\n')).toContain('provenance.license');
    expect(messages(realList({ redistribution: 'unknown' })).join('\n')).toContain('provenance.redistribution');
    expect(messages(realList({}, 'unknown'))).toEqual(['origin: A reviewed file must state the origin of its content (not "unknown").']);
    expect(messages(realList({}, 'cpic')).join('\n')).toContain('origin');
    const draft = { ...realList({ license: 'unknown', redistribution: 'unknown' }, 'unknown'), review: { status: 'unreviewed' } };
    expect(messages(draft)).toEqual([]);
    expect(messages({ ...list(), origin: 'unknown', provenance: { ...base.provenance, license: 'unknown', redistribution: 'unknown' } })).toEqual([]);
  });

  it('is never a CPIC knowledge file, but is a file a reviewer hashes and signs', () => {
    expect(knowledgeFileSchema.safeParse(list()).success).toBe(false);
    expect(signableKnowledgeFileSchema.parse(list())).toEqual(list());
    // control: the signable union still reads the CPIC kinds as they are
    expect(signableKnowledgeFileSchema.parse(functionPairMap())).toEqual(geneMapFileSchema.parse(functionPairMap()));
  });
});

describe('schema 1.4 ontology extensions (spec 054)', () => {
  const s14Base = { ...base, schemaVersion: '1.4' } as const;

  it('parses copy-number alleles and resolves canonical CNV diplotypes only when opted in', () => {
    expect(parseCopyNumberAllele('*1x2')).toEqual({ base: '*1', copies: 2 });
    expect(parseCopyNumberAllele('*1xN')).toBeUndefined();
    expect(parseCopyNumberAllele('*1x0')).toBeUndefined();

    const names = ['*1', '*2', '*4'];
    expect(resolveDiplotypeAlleles(names, '*4/*1x2')).toBeUndefined();
    expect(resolveDiplotypeAlleles(names, '*4/*1x2', { maxCopies: 6 })).toEqual({
      canonical: '*1x2/*4',
      left: { name: '*1x2', base: '*1', copies: 2 },
      right: { name: '*4', base: '*4', copies: 1 },
    });
    expect(resolveDiplotypeAlleles(names, '*1x7/*4', { maxCopies: 6 })).toBeUndefined();
    expect(resolveDiplotypeAlleles(names, '*4x2/*1', { maxCopies: 6, copyableAlleles: ['*1'] })).toBeUndefined();
  });

  it('accepts schema 1.4 copyNumberSupport, allele-carrier, and quantitative-activity gene maps', () => {
    const cnvMap = {
      ...s14Base,
      id: 'gened-cnv',
      kind: 'gene-phenotype-map',
      gene: 'GENED',
      hgncId: 'syn-hgnc-gened',
      origin: 'cpic',
      pharmvarVersion: 'syn-pharmvar-1',
      copyNumberSupport: { maxCopies: 6, multiplierMethod: 'linear', copyableAlleles: ['*1'] },
      alleles: makeAlleles(),
      phenotypes: ['Low', 'High'],
      method: {
        type: 'activity-score',
        ranges: [
          { min: 0, minInclusive: true, max: 1, maxInclusive: true, phenotype: 'Low' },
          { min: 1, minInclusive: false, max: 10, maxInclusive: true, phenotype: 'High' },
        ],
      },
    };
    expect(geneMapFileSchema.parse(cnvMap)).toEqual(cnvMap);

    const carrierMap = {
      ...s14Base,
      id: 'genee-hla',
      kind: 'gene-phenotype-map',
      gene: 'GENEE',
      hgncId: 'syn-hgnc-genee',
      origin: 'cpic',
      pharmvarVersion: 'syn-pharmvar-1',
      alleles: [{ name: '*57:01', function: 'Positive' }],
      phenotypes: ['Positive', 'Negative'],
      method: {
        type: 'allele-carrier',
        rows: [
          { allele: '*57:01', carrierState: 'positive', phenotype: 'Positive' },
          { allele: '*57:01', carrierState: 'negative', phenotype: 'Negative' },
        ],
      },
    };
    expect(geneMapFileSchema.parse(carrierMap)).toEqual(carrierMap);

    const enzymeMap = {
      ...s14Base,
      id: 'genef-g6pd',
      kind: 'gene-phenotype-map',
      gene: 'GENEF',
      hgncId: 'syn-hgnc-genef',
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
    };
    expect(geneMapFileSchema.parse(enzymeMap)).toEqual(enzymeMap);

    // Schema 1.3 refuses 1.4-only fields and methods
    expect(geneMapFileSchema.safeParse({ ...cnvMap, schemaVersion: '1.3' }).success).toBe(false);
    expect(geneMapFileSchema.safeParse({ ...carrierMap, schemaVersion: '1.3' }).success).toBe(false);
    expect(geneMapFileSchema.safeParse({ ...enzymeMap, schemaVersion: '1.3' }).success).toBe(false);
  });

  it('accepts schema 1.4 guideline context, cpicLevel, and externalRefs, and refuses them on 1.3', () => {
    const g14 = {
      ...s14Base,
      id: 'druga-pci',
      kind: 'guideline',
      guidelineVersion: '2026.1',
      title: 'Synthetic DrugA PCI Guideline',
      drug: 'druga',
      rxcui: 'syn-rxcui-druga',
      cpicLevel: 'A',
      context: {
        indication: { system: 'snomed', code: '415070008', label: 'Percutaneous coronary intervention' },
        population: 'adult',
        route: ['oral'],
      },
      externalRefs: [{ origin: 'fda', label: 'FDA PGx Association Table', url: 'https://example.invalid/fda' }],
      genes: ['GENEA'],
      supersedes: [],
      recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic' })],
    };
    expect(guidelineFileSchema.parse(g14)).toEqual(g14);
    expect(guidelineFileSchema.safeParse({ ...g14, schemaVersion: '1.3' }).success).toBe(false);
  });

  it('accepts carrier and activity gene inputs and evaluation context options', () => {
    expect(geneInputSchema.parse({ gene: 'GENEE', state: 'carrier', allele: '*57:01', carrierState: 'positive', callSource: 'lab-report' })).toBeTruthy();
    expect(geneInputSchema.parse({ gene: 'GENEF', state: 'activity', value: 3.25, unit: 'U/g Hb', callSource: 'lab-report' })).toBeTruthy();
    expect(evaluationOptionsSchema.parse({ drugs: ['druga'], context: { indicationCode: '415070008', population: 'adult', route: 'oral' } })).toBeTruthy();
  });
});

describe('schema 1.5 row-level clinical predicates', () => {
  const s15Base = { ...base, schemaVersion: '1.5' } as const;

  const makeGuideline15 = (overrides: Record<string, unknown> = {}) => ({
    ...s15Base,
    id: 'drugq-predicates',
    kind: 'guideline',
    guidelineVersion: '2026.2',
    title: 'Synthetic DrugQ Predicate Guideline',
    drug: 'drugq',
    rxcui: 'syn-rxcui-drugq',
    cpicLevel: 'A',
    genes: ['GENEA'],
    supersedes: [],
    recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic' })],
    ...overrides,
  });

  it('compares numeric values in exact integer thousandths', () => {
    expect(toThousandths(0.1 + 0.2)).toBe(300);
    expect(toThousandths(40.125)).toBe(40125);
    expect(hasAtMostThreeDecimals(40.125)).toBe(true);
    expect(hasAtMostThreeDecimals(40.1234)).toBe(false);
    expect(hasAtMostThreeDecimals(Number.NaN)).toBe(false);
  });

  it('accepts disjoint activityScores, weightKg, and genePresence no-result predicates on schema 1.5', () => {
    const activityGuideline = makeGuideline15({
      recommendations: [
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { exact: [1] } } } }),
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { exact: [1.5] } } } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { min: 0, minInclusive: true, max: 0.5, maxInclusive: true } } } }),
      ],
    });
    expect(guidelineFileSchema.parse(activityGuideline)).toEqual(activityGuideline);

    const weightGuideline = makeGuideline15({
      id: 'drugq-weight',
      context: { population: 'pediatric', weightKg: { max: 40, maxInclusive: true } },
      recommendations: [
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { weightKg: { max: 20, maxInclusive: true } } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { weightKg: { min: 20, minInclusive: false, max: 40, maxInclusive: true } } }),
      ],
      notCovered: [{ when: { GENEA: 'Poor' }, whenPredicates: { weightKg: { min: 40, minInclusive: false } }, note: 'Adult/over-40kg table applies.' }],
    });
    expect(guidelineFileSchema.parse(weightGuideline)).toEqual(weightGuideline);

    const partialGuideline = makeGuideline15({
      id: 'drugq-partial',
      genes: ['GENEA', 'GENEB'],
      recommendations: [
        cell({ GENEA: 'Normal', GENEB: 'Normal' }, { origin: 'cpic' }),
        cell({ GENEA: 'Normal' }, { origin: 'cpic', whenPredicates: { genePresence: { GENEB: 'no-result' } } }),
      ],
    });
    expect(guidelineFileSchema.parse(partialGuideline)).toEqual(partialGuideline);

    // Schema 1.4 refuses 1.5-only fields
    expect(guidelineFileSchema.safeParse({ ...activityGuideline, schemaVersion: '1.4' }).success).toBe(false);
    expect(guidelineFileSchema.safeParse({ ...weightGuideline, schemaVersion: '1.4' }).success).toBe(false);
    expect(guidelineFileSchema.safeParse({ ...partialGuideline, schemaVersion: '1.4' }).success).toBe(false);
  });

  it('refuses overlapping activityScores, weightKg, and unconstrained fallback rows on schema 1.5', () => {
    const overlappingExact = makeGuideline15({
      recommendations: [
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { exact: [1, 1.5] } } } }),
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { exact: [1.5] } } } }),
      ],
    });
    expect(issuesOf(guidelineFileSchema, overlappingExact).join('|')).toContain('overlaps another row');

    const touchingRange = makeGuideline15({
      recommendations: [
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { weightKg: { max: 40, maxInclusive: true } } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { weightKg: { min: 40, minInclusive: true } } }),
      ],
    });
    expect(issuesOf(guidelineFileSchema, touchingRange).join('|')).toContain('overlaps another row');

    const unconstrainedMix = makeGuideline15({
      recommendations: [
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { exact: [1] } } } }),
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic' }),
      ],
    });
    expect(issuesOf(guidelineFileSchema, unconstrainedMix).join('|')).toContain('overlaps another row');

    const overlappingNotCovered = makeGuideline15({
      recommendations: [
        cell({ GENEA: 'Intermediate' }, { origin: 'cpic', whenPredicates: { activityScores: { GENEA: { min: 1, minInclusive: true, max: 1.5, maxInclusive: true } } } }),
      ],
      notCovered: [{ when: { GENEA: 'Intermediate' }, whenPredicates: { activityScores: { GENEA: { exact: [1.5] } } }, note: 'Overlaps.' }],
    });
    expect(issuesOf(guidelineFileSchema, overlappingNotCovered).join('|')).toContain('overlaps a recommendation row');
  });

  it('refuses contradictory genePresence or invalid numeric ranges on schema 1.5', () => {
    // Gene marked no-result cannot also give a phenotype in when or an activityScore
    expect(
      issuesOf(
        guidelineFileSchema,
        makeGuideline15({
          genes: ['GENEA', 'GENEB'],
          recommendations: [cell({ GENEA: 'Normal', GENEB: 'Normal' }, { origin: 'cpic', whenPredicates: { genePresence: { GENEB: 'no-result' } } })],
        }),
      ).join('|'),
    ).toContain('cannot also give a phenotype');

    expect(
      issuesOf(
        guidelineFileSchema,
        makeGuideline15({
          genes: ['GENEA', 'GENEB'],
          recommendations: [cell({ GENEA: 'Normal' }, { origin: 'cpic', whenPredicates: { genePresence: { GENEB: 'no-result' }, activityScores: { GENEB: { exact: [1] } } } })],
        }),
      ).join('|'),
    ).toContain('cannot also state an activityScore predicate');

    // Empty numeric range or missing inclusivity flag
    expect(
      issuesOf(
        guidelineFileSchema,
        makeGuideline15({
          recommendations: [cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { weightKg: { min: 40, minInclusive: false, max: 40, maxInclusive: true } } })],
        }),
      ).join('|'),
    ).toContain('This range is empty.');
    expect(
      issuesOf(
        guidelineFileSchema,
        makeGuideline15({
          recommendations: [cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { weightKg: { max: 40 } } })],
        }),
      ).join('|'),
    ).toContain('Specify maxInclusive when max is set.');
  });

  it('validates weightKg on evaluationContextSchema strictly', () => {
    expect(evaluationContextSchema.parse({ population: 'pediatric', weightKg: 40 })).toEqual({ population: 'pediatric', weightKg: 40 });
    expect(evaluationContextSchema.parse({ weightKg: 40.125 })).toEqual({ weightKg: 40.125 });
    expect(evaluationContextSchema.safeParse({ weightKg: 0 }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ weightKg: -5 }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ weightKg: 500.1 }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ weightKg: 40.1234 }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ weightKg: '40' }).success).toBe(false);
  });

  it('canonicalizes dailyDose across mg/day and g/day and enforces cross-unit disjointness, treatmentHistory, therapyPhase, alternativesAvailable, doseIntent, and ageYears', () => {
    expect(toDailyDoseMgThousandths(1000, 'mg/day')).toBe(1_000_000);
    expect(toDailyDoseMgThousandths(1, 'g/day')).toBe(1_000_000);
    expect(toDailyDoseMgThousandths(1.001, 'g/day')).toBe(1_001_000);

    // Cross-unit disjoint dailyDose: <= 1 g/day vs > 1000 mg/day
    const doseGuideline = makeGuideline15({
      id: 'drugq-dose',
      context: { ageYears: { min: 18, minInclusive: true }, doseIntent: 'low-initial-dose' },
      recommendations: [cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { dailyDose: { max: 1, maxInclusive: true, unit: 'g/day' } } })],
      notCovered: [
        {
          when: { GENEA: 'Poor' },
          whenPredicates: { dailyDose: { min: 1000, minInclusive: false, unit: 'mg/day' } },
          note: 'Doses > 1 g/day are outside scope.',
        },
      ],
    });
    expect(guidelineFileSchema.parse(doseGuideline)).toEqual(doseGuideline);

    // Cross-unit overlap: <= 1 g/day vs >= 1000 mg/day overlaps at 1000 mg/day!
    const overlappingDose = makeGuideline15({
      id: 'drugq-dose-overlap',
      recommendations: [
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { dailyDose: { max: 1, maxInclusive: true, unit: 'g/day' } } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { dailyDose: { min: 1000, minInclusive: true, unit: 'mg/day' } } }),
      ],
    });
    expect(issuesOf(guidelineFileSchema, overlappingDose).join('|')).toContain('overlaps another row');

    // Neuro-style treatmentHistory + therapyPhase + alternativesAvailable
    const neuroGuideline = makeGuideline15({
      id: 'drugq-neuro',
      recommendations: [
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { treatmentHistory: 'naive', alternativesAvailable: true } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { treatmentHistory: 'naive', alternativesAvailable: false, therapyPhase: 'loading' } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { treatmentHistory: 'naive', alternativesAvailable: false, therapyPhase: 'maintenance' } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { treatmentHistory: 'continuous-tolerated-gt-3m' } }),
      ],
    });
    expect(guidelineFileSchema.parse(neuroGuideline)).toEqual(neuroGuideline);

    // Unconstrained alternativesAvailable alongside constrained row must be refused
    const overlappingNeuro = makeGuideline15({
      id: 'drugq-neuro-overlap',
      recommendations: [
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { treatmentHistory: 'naive', alternativesAvailable: true } }),
        cell({ GENEA: 'Poor' }, { origin: 'cpic', whenPredicates: { treatmentHistory: 'naive' } }),
      ],
    });
    expect(issuesOf(guidelineFileSchema, overlappingNeuro).join('|')).toContain('overlaps another row');

    // Schema 1.4 refuses all Slice 3 context fields
    expect(guidelineFileSchema.safeParse({ ...doseGuideline, schemaVersion: '1.4' }).success).toBe(false);
    expect(guidelineFileSchema.safeParse(makeGuideline15({ schemaVersion: '1.4', context: { treatmentHistory: 'naive' } })).success).toBe(false);
    expect(guidelineFileSchema.safeParse(makeGuideline15({ schemaVersion: '1.4', context: { therapyPhase: 'loading' } })).success).toBe(false);
    expect(guidelineFileSchema.safeParse(makeGuideline15({ schemaVersion: '1.4', context: { alternativesAvailable: true } })).success).toBe(false);

    // EvaluationContext validation for Slice 3 fields
    expect(
      evaluationContextSchema.parse({
        ageYears: 12.5,
        doseIntent: 'high-initial-dose',
        dailyDose: { value: 325, unit: 'mg/day' },
        treatmentHistory: 'interrupted-or-prior-reaction',
        therapyPhase: 'maintenance',
        alternativesAvailable: false,
      }),
    ).toEqual({
      ageYears: 12.5,
      doseIntent: 'high-initial-dose',
      dailyDose: { value: 325, unit: 'mg/day' },
      treatmentHistory: 'interrupted-or-prior-reaction',
      therapyPhase: 'maintenance',
      alternativesAvailable: false,
    });
    expect(evaluationContextSchema.safeParse({ dailyDose: { value: 0, unit: 'mg/day' } }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ dailyDose: { value: 100.1, unit: 'g/day' } }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ dailyDose: { value: 500, unit: 'mcg/day' } }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ ageYears: 0 }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ ageYears: 151 }).success).toBe(false);
    expect(evaluationContextSchema.safeParse({ alternativesAvailable: 'true' }).success).toBe(false);
  });
});
