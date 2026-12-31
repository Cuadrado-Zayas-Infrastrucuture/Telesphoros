import type { GenomicCheck } from '@telesphoros/shared-types';
import { describe, expect, it } from 'vitest';
import { LIST_WORDS } from './genomicProfileWords';
import { groupMedicines, medicineFilters, medicineLines, medicinesOf } from './medicineList';

// Invented drugs and results.
const check = (rxcui: string, word: GenomicCheck['word'], outcomes: string[] = [], extra: Partial<GenomicCheck> = {}) =>
  ({
    rxcui,
    name: `syn-${rxcui}`,
    word,
    knowledgeChanged: false,
    conflict: false,
    results: outcomes.map((outcome, i) => ({ resultId: `${rxcui}-${i}`, evaluationId: 'e', outcome, genes: [] })),
    ...extra,
  }) as unknown as GenomicCheck;

it("groups by outcome in one fixed order, keeps the server's order inside a group, and leaves out empty groups", () => {
  const groups = groupMedicines(
    medicinesOf([
      check('1', 'no-guideline-loaded'),
      check('2', 'held', ['held']),
      check('3', 'review', ['shown']),
      check('4', 'held', ['held']),
      check('5', 'no-recommendation', ['abstained']),
    ]),
  );
  expect(groups.map((group) => [group.outcome, group.medicines.map((medicine) => medicine.check.rxcui)])).toEqual([
    ['shown', ['3']],
    ['held', ['2', '4']],
    ['abstained', ['5']],
    ['no-guideline', ['1']],
  ]);
});

it('never loses a medicine: every word the server can send has a group', () => {
  const words: GenomicCheck['word'][] = ['review', 'held', 'no-recommendation', 'no-guideline-loaded'];
  const grouped = groupMedicines(medicinesOf(words.map((word, i) => check(String(i), word)))).flatMap((group) => group.medicines);
  expect(grouped).toHaveLength(words.length);
});

it('tells two entries of one drug apart', () => {
  const keys = medicinesOf([check('1', 'review'), check('1', 'review')]).map((medicine) => medicine.key);
  expect(new Set(keys).size).toBe(2);
});

describe('the lines on a row', () => {
  it('says a decision is recorded only when every recommendation has one', () => {
    const two = check('1', 'review', ['shown', 'shown']);
    expect(medicineLines(two, new Set(['1-0']))).toEqual([]);
    expect(medicineLines(two, new Set(['1-0', '1-1']))).toEqual([LIST_WORDS.decided]);
    // a medicine with nothing to decide never says it
    expect(medicineLines(check('2', 'held', ['held']), new Set(['2-0']))).toEqual([]);
  });

  it('says when reports disagree and when the guidelines changed, whatever the group', () => {
    for (const word of ['review', 'held', 'no-recommendation', 'no-guideline-loaded'] as const) {
      expect(medicineLines(check('1', word, [], { conflict: true }), new Set())).toEqual([LIST_WORDS.disagree]);
      expect(medicineLines(check('1', word, [], { knowledgeChanged: true }), new Set())).toEqual([LIST_WORDS.changed]);
    }
  });

  it('counts a notice about the drug itself and one about another medication', () => {
    expect(medicineLines(check('1', 'no-guideline-loaded', [], { contextNotices: [{}] } as never), new Set())).toEqual([LIST_WORDS.canChange]);
    expect(medicineLines(check('1', 'no-guideline-loaded', [], { candidateNotices: [{}] } as never), new Set())).toEqual([LIST_WORDS.canChange]);
  });
});

it('keeps a mixed hold visible alongside pending and then recorded recommendations', () => {
  const [mixed] = medicinesOf([check('1', 'review', ['shown', 'held', 'shown'])]);
  const status = { pending: new Set(['1-2']), decided: new Set(['1-0']), partial: false, loading: false };
  expect(medicineFilters(mixed!, status)).toMatchObject({ held: true, pending: true, recorded: false });
  expect(medicineFilters(mixed!, { ...status, pending: new Set(), decided: new Set(['1-0', '1-2']) })).toMatchObject({ held: true, pending: false, recorded: true });
});
