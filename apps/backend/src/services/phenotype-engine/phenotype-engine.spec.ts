import { mapCarrierPhenotype, mapPhenotype, mapQuantitativeActivity } from './phenotype-engine';
import { loadKnowledge } from '../knowledge/knowledge-loader';
import type { KnowledgeSet } from '../knowledge/knowledge-set';
import { SYNTHETIC_DIR } from '../../../test/helpers/knowledge';

let knowledge: KnowledgeSet;
beforeAll(async () => {
  knowledge = await loadKnowledge({ directory: SYNTHETIC_DIR, mode: 'non-production' });
});
const map = (gene: string) => knowledge.gene(gene)!;

describe('mapPhenotype: function-pair', () => {
  it.each([
    ['*1/*1', 'Synthetic Normal'],
    ['*1/*3', 'Synthetic Intermediate'],
    ['*3/*1', 'Synthetic Intermediate'],
    ['*1/*2', 'Synthetic Intermediate'],
    ['*3/*3', 'Synthetic Intermediate'],
    ['*3/*2', 'Synthetic Poor'],
    ['*2/*2', 'Synthetic Poor'],
  ])('%s -> %s', (diplotype, phenotype) => {
    const result = mapPhenotype(map('GENEA'), diplotype);
    expect(result).toMatchObject({ status: 'determined', gene: 'GENEA', phenotype, activityScore: null });
  });

  it('returns the canonical spelling', () => {
    expect(mapPhenotype(map('GENEA'), '*3/*1')).toMatchObject({ diplotype: '*1/*3' });
  });
});

describe('mapPhenotype: activity score', () => {
  it.each([
    ['*3/*3', 0, 'Synthetic Low'],
    ['*3/*4', 0.25, 'Synthetic Low'],
    ['*4/*4', 0.5, 'Synthetic Low'], // 0.25 + 0.25: exact edge, inclusive
    ['*2/*3', 0.5, 'Synthetic Low'],
    ['*2/*4', 0.75, 'Synthetic Medium'],
    ['*2/*2', 1, 'Synthetic Medium'],
    ['*1/*2', 1.5, 'Synthetic Medium'],
    ['*1/*1', 2, 'Synthetic High'],
  ])('%s scores %s -> %s', (diplotype, activityScore, phenotype) => {
    expect(mapPhenotype(map('GENEB'), diplotype)).toMatchObject({ status: 'determined', phenotype, activityScore });
  });

  it('a score in the gap between ranges has no phenotype', () => {
    expect(mapPhenotype(map('GENEB'), '*1/*5')).toEqual({ status: 'unresolved', gene: 'GENEB', reasonCode: 'no-phenotype-mapping' });
  });

  it('is exact where floating point would not be: 0.1 + 0.2 is 0.3', () => {
    const base = map('GENEB');
    const custom = {
      ...base,
      alleles: [
        { name: '*1', function: 'Normal function', activityValue: 0.1 },
        { name: '*2', function: 'Normal function', activityValue: 0.2 },
      ],
      phenotypes: ['Exactly point three'],
      method: { type: 'activity-score' as const, ranges: [{ min: 0.3, minInclusive: true, max: 0.3, maxInclusive: true, phenotype: 'Exactly point three' }] },
    };
    expect(mapPhenotype(custom, '*1/*2')).toMatchObject({ status: 'determined', phenotype: 'Exactly point three', activityScore: 0.3 });
  });
});

describe('mapPhenotype: activity-score edges do not depend on the order of the ranges', () => {
  const custom = (ranges: { min: number; minInclusive: boolean; max: number; maxInclusive: boolean; phenotype: string }[]) => ({
    ...map('GENEB'),
    alleles: [
      { name: '*1', function: 'f', activityValue: 0.5 },
      { name: '*2', function: 'f', activityValue: 0.25 },
      { name: '*3', function: 'f', activityValue: 0.29 },
      { name: '*4', function: 'f', activityValue: 0 },
    ],
    phenotypes: ['Lower', 'Upper'],
    method: { type: 'activity-score' as const, ranges },
  });
  const lower = { min: 0, minInclusive: true, max: 1, maxInclusive: true, phenotype: 'Lower' };
  const upper = { min: 1, minInclusive: false, max: 2, maxInclusive: true, phenotype: 'Upper' };

  it('an exclusive lower bound excludes the edge score, whichever range is listed first', () => {
    for (const ranges of [
      [lower, upper],
      [upper, lower],
    ]) {
      expect(mapPhenotype(custom(ranges), '*1/*1')).toMatchObject({ phenotype: 'Lower', activityScore: 1 });
    }
    // Only the exclusive range exists: the edge itself is in no range.
    expect(mapPhenotype(custom([upper]), '*1/*1')).toMatchObject({ status: 'unresolved', reasonCode: 'no-phenotype-mapping' });
  });

  it('an exclusive upper bound excludes the edge score', () => {
    const below = { min: 0, minInclusive: true, max: 1, maxInclusive: false, phenotype: 'Lower' };
    expect(mapPhenotype(custom([below]), '*1/*1')).toMatchObject({ status: 'unresolved', reasonCode: 'no-phenotype-mapping' });
    expect(mapPhenotype(custom([below]), '*2/*2')).toMatchObject({ phenotype: 'Lower', activityScore: 0.5 });
  });

  it('adds values that floating point gets wrong (0 + 0.29 is 28.999999999999996 when multiplied by 100)', () => {
    const exact = { min: 0.29, minInclusive: true, max: 0.29, maxInclusive: true, phenotype: 'Lower' };
    expect(mapPhenotype(custom([exact]), '*3/*4')).toMatchObject({ status: 'determined', activityScore: 0.29 });
  });
});

describe('mapPhenotype: diplotype table', () => {
  it('matches a row written in the other order', () => {
    expect(mapPhenotype(map('GENEC'), '*1/*2')).toMatchObject({ phenotype: 'Synthetic Alpha', diplotype: '*1/*2' });
    expect(mapPhenotype(map('GENEC'), '*2/*1')).toMatchObject({ phenotype: 'Synthetic Alpha', diplotype: '*1/*2' });
  });
  it('a combination with no row has no phenotype', () => {
    for (const diplotype of ['*1/*3', '*2/*2', '*2/*3']) {
      expect(mapPhenotype(map('GENEC'), diplotype)).toMatchObject({ status: 'unresolved', reasonCode: 'no-phenotype-mapping' });
    }
  });
});

describe('mapPhenotype: input it will not guess about', () => {
  it.each(['', '*1', '*1/', '/*1', '*1/*1/*1', '*1|*1', ' *1/*1', '*1/*1 ', '*1 /*1', '*1/ *1'])('malformed %j', (diplotype) => {
    expect(mapPhenotype(map('GENEA'), diplotype)).toEqual({ status: 'unresolved', gene: 'GENEA', reasonCode: 'malformed-diplotype' });
  });
  it.each(['*1/*9', '*9/*9', '*1/*10', '*1/1', '*1/*1.0'])('unknown allele %j', (diplotype) => {
    expect(mapPhenotype(map('GENEA'), diplotype)).toEqual({ status: 'unresolved', gene: 'GENEA', reasonCode: 'allele-not-in-definitions' });
  });
  it('allele names are case sensitive', () => {
    expect(mapPhenotype(map('GENEA'), '*1/*1')).toMatchObject({ status: 'determined' });
    const lower = { ...map('GENEA'), alleles: map('GENEA').alleles!.map((a) => ({ ...a, name: a.name.replace(/\*/g, 'x') })) };
    expect(mapPhenotype(lower, '*1/*1')).toMatchObject({ reasonCode: 'allele-not-in-definitions' });
  });
});

describe('mapPhenotype: a gene reported as a phenotype has no allele tables', () => {
  it('cannot interpret a diplotype for it, and says so by reason (never guesses)', () => {
    expect(mapPhenotype(knowledge.gene('GENEE')!, '*1/*1')).toEqual({ status: 'unresolved', gene: 'GENEE', reasonCode: 'no-gene-definition' });
  });
});

describe('mapPhenotype: privacy and purity', () => {
  it('never copies the input into an indeterminate result', () => {
    const secret = '*SECRET-ALLELE-9/*1';
    expect(JSON.stringify(mapPhenotype(map('GENEA'), secret))).not.toContain('SECRET');
    expect(JSON.stringify(mapPhenotype(map('GENEA'), '*SECRET|*1'))).not.toContain('SECRET');
  });
  it('does not change its inputs, and gives the same answer every time', () => {
    const frozen = structuredClone(map('GENEB'));
    const deepFreeze = (value: unknown): void => {
      if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
      }
    };
    deepFreeze(frozen);
    const first = mapPhenotype(frozen, '*2/*4');
    for (let i = 0; i < 5; i += 1) expect(mapPhenotype(frozen, '*2/*4')).toEqual(first);
  });
});

describe('schema 1.4 phenotype mappings (spec 054)', () => {
  const s14Provenance = {
    source: 'SYNTHETIC TEST',
    sourceUrl: 'https://example.invalid/syn',
    retrievedAt: '2026-11-30',
    sourceVersion: '1',
    license: 'proprietary' as const,
    redistribution: 'restricted' as const,
  };
  const base14 = { schemaVersion: '1.4' as const, synthetic: true, provenance: s14Provenance, review: { status: 'unreviewed' as const }, origin: 'cpic' as const };

  it('computes linear copy-number activity scores when copyNumberSupport is configured, and fails closed otherwise', () => {
    const cnvMap = {
      ...base14,
      id: 'genex-cnv',
      kind: 'gene-phenotype-map' as const,
      gene: 'GENEX',
      hgncId: 'syn-hgnc-genex',
      pharmvarVersion: 'syn-pharmvar-1',
      copyNumberSupport: { maxCopies: 4, multiplierMethod: 'linear' as const, copyableAlleles: ['*1'] },
      alleles: [
        { name: '*1', function: 'Normal function', activityValue: 1 },
        { name: '*4', function: 'No function', activityValue: 0 },
      ],
      phenotypes: ['Poor', 'Normal', 'Ultrarapid'],
      method: {
        type: 'activity-score' as const,
        ranges: [
          { min: 0, minInclusive: true, max: 0.5, maxInclusive: true, phenotype: 'Poor' },
          { min: 0.5, minInclusive: false, max: 2.25, maxInclusive: true, phenotype: 'Normal' },
          { min: 2.25, minInclusive: false, max: 10, maxInclusive: true, phenotype: 'Ultrarapid' },
        ],
      },
    };
    expect(mapPhenotype(cnvMap, '*4/*1x3')).toEqual({ status: 'determined', gene: 'GENEX', diplotype: '*1x3/*4', phenotype: 'Ultrarapid', activityScore: 3 });
    expect(mapPhenotype(cnvMap, '*1x5/*4')).toEqual({ status: 'unresolved', gene: 'GENEX', reasonCode: 'allele-not-in-definitions' });
    expect(mapPhenotype(cnvMap, '*4x2/*1')).toEqual({ status: 'unresolved', gene: 'GENEX', reasonCode: 'allele-not-in-definitions' });
    expect(mapPhenotype({ ...cnvMap, copyNumberSupport: undefined }, '*1x2/*4')).toEqual({
      status: 'unresolved',
      gene: 'GENEX',
      reasonCode: 'allele-not-in-definitions',
    });
  });

  it('maps allele-carrier calls and refuses unknown alleles', () => {
    const carrierMap = {
      ...base14,
      id: 'geneh-hla',
      kind: 'gene-phenotype-map' as const,
      gene: 'GENEH',
      hgncId: 'syn-hgnc-geneh',
      pharmvarVersion: 'syn-pharmvar-1',
      alleles: [{ name: '*57:01', function: 'Risk allele' }],
      phenotypes: ['Positive', 'Negative'],
      method: {
        type: 'allele-carrier' as const,
        rows: [
          { allele: '*57:01', carrierState: 'positive' as const, phenotype: 'Positive' },
          { allele: '*57:01', carrierState: 'negative' as const, phenotype: 'Negative' },
        ],
      },
    };
    expect(mapCarrierPhenotype(carrierMap, '*57:01', 'positive')).toEqual({
      status: 'determined',
      gene: 'GENEH',
      diplotype: null,
      phenotype: 'Positive',
      activityScore: null,
    });
    expect(mapCarrierPhenotype(carrierMap, '*15:02', 'positive')).toEqual({ status: 'unresolved', gene: 'GENEH', reasonCode: 'allele-not-in-definitions' });
  });

  it('maps quantitative enzyme activity only when units match exactly', () => {
    const activityMap = {
      ...base14,
      id: 'geneg-g6pd',
      kind: 'gene-phenotype-map' as const,
      gene: 'GENEG',
      hgncId: 'syn-hgnc-geneg',
      phenotypes: ['Deficient', 'Normal'],
      method: {
        type: 'quantitative-activity' as const,
        unit: 'U/g Hb',
        ranges: [
          { min: 0, minInclusive: true, max: 4.5, maxInclusive: false, phenotype: 'Deficient' },
          { min: 4.5, minInclusive: true, max: 100, maxInclusive: true, phenotype: 'Normal' },
        ],
      },
    };
    expect(mapQuantitativeActivity(activityMap, 3.25, 'U/g Hb')).toEqual({
      status: 'determined',
      gene: 'GENEG',
      diplotype: null,
      phenotype: 'Deficient',
      activityScore: 3.25,
    });
    expect(mapQuantitativeActivity(activityMap, 3.25, 'IU/L')).toEqual({ status: 'unresolved', gene: 'GENEG', reasonCode: 'no-phenotype-mapping' });
  });
});
