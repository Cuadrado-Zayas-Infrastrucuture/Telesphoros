import { describe, expect, it } from 'vitest';
import { checkOutcome, checkWordLabel, evaluationStanding, isNoGuidanceOutcome, knownOutcome, wordLabel, wordOutcome } from './resultStatus';

const CHANGED = 'The guidelines have changed since this result was made. A pharmacist must check whether it still applies.';
const UNKNOWN = 'Could not confirm that this result used the guidelines in use now.';
type Knowledge = { evaluatedWith: string; loadedNow: string | null; status: 'same' | 'changed' | 'unknown' } | undefined;

const standing = (knowledge: Knowledge, change: { state?: 'active' | 'retracted' | 'superseded'; current?: boolean } = {}) =>
  evaluationStanding({ state: change.state ?? 'active', current: change.current ?? true, advisory: { activeDisputes: 0, patientLink: 'verified', knowledge } });
const messages = (knowledge: Knowledge, change?: Parameters<typeof standing>[1]) => standing(knowledge, change).notices.map((notice) => notice.message);

describe('evaluationStanding: the guidelines a result used', () => {
  it('says nothing while they are the ones in use', () => {
    expect(standing({ evaluatedWith: 'a', loadedNow: 'a', status: 'same' })).toEqual({ notices: [], fold: false });
  });

  it('warns when they have changed, and leaves the result readable', () => {
    expect(standing({ evaluatedWith: 'a', loadedNow: 'b', status: 'changed' })).toEqual({ notices: [{ tone: 'warning', message: CHANGED }], fold: false });
  });

  it('warns that it could not confirm them when that cannot be compared, or the API is older than this screen', () => {
    expect(messages({ evaluatedWith: 'a', loadedNow: null, status: 'unknown' })).toEqual([UNKNOWN]);
    expect(messages(undefined)).toEqual([UNKNOWN]);
  });

  it('adds nothing to a result that already says not to use it', () => {
    const changed = { evaluatedWith: 'a', loadedNow: 'b', status: 'changed' } as const;
    expect(messages(changed, { current: false })).toEqual(['Not the current result for this report.']);
    expect(messages(changed, { state: 'retracted' })).toEqual(['Withdrawn. Do not use this result.']);
    expect(messages(changed, { state: 'superseded' })).toEqual(['Replaced by a newer result. Do not use this one.']);
  });
});

// C2/C3: one outcome vocabulary. A drug check's word and its stored results read in the same words, including the word
// `no-recommendation`, which covers both an abstained evaluation and a guideline that publishes no recommendation.
const check = (word: 'review' | 'held' | 'no-recommendation' | 'no-guideline-loaded', outcomes: string[]) => ({
  word,
  results: outcomes.map((outcome, index) => ({ outcome, resultId: `result-${index}` })),
});

describe('checkOutcome and checkWordLabel: the drug check reads as its stored results', () => {
  it('maps each word to the stored outcome it stands for', () => {
    expect(wordOutcome('review')).toBe('shown');
    expect(wordOutcome('held')).toBe('held');
    expect(wordOutcome('no-recommendation')).toBe('no-published-recommendation');
    expect(wordOutcome('no-guideline-loaded')).toBe('no-guideline');
    expect(wordLabel('review')).toBe('Recommendation');
    expect(wordLabel('held')).toBe('On hold: needs review');
    expect(wordLabel('no-recommendation')).toBe('The guideline gives no recommendation for this case');
    expect(wordLabel('no-guideline-loaded')).toBe('No guideline for this drug');
  });

  it('reads the check results, with the server wordOf precedence (shown, held, no-published-recommendation, abstained)', () => {
    expect(checkOutcome(check('review', ['shown']))).toBe('shown');
    expect(checkWordLabel(check('review', ['shown']))).toBe('Recommendation');
    expect(checkOutcome(check('held', ['held']))).toBe('held');
    expect(checkWordLabel(check('held', ['held']))).toBe('On hold: needs review');
    // a held result beside a shown one is visible (P1): shown wins
    expect(checkOutcome(check('review', ['held', 'shown']))).toBe('shown');
    // a held result beside an abstained one: held wins
    expect(checkOutcome(check('no-recommendation', ['abstained', 'held']))).toBe('held');
  });

  it('disambiguates no-recommendation from its results: abstained reads as Could not be evaluated', () => {
    expect(checkOutcome(check('no-recommendation', ['abstained']))).toBe('abstained');
    expect(checkWordLabel(check('no-recommendation', ['abstained']))).toBe('Could not be evaluated');
    expect(checkOutcome(check('no-recommendation', ['no-published-recommendation']))).toBe('no-published-recommendation');
    expect(checkWordLabel(check('no-recommendation', ['no-published-recommendation']))).toBe('The guideline gives no recommendation for this case');
  });

  it('falls back to the word when a check has no matching results', () => {
    expect(checkOutcome(check('no-guideline-loaded', []))).toBe('no-guideline');
    expect(checkWordLabel(check('no-guideline-loaded', []))).toBe('No guideline for this drug');
    expect(checkOutcome(check('no-recommendation', []))).toBe('no-published-recommendation');
  });

  it('never reads an unknown outcome as a recommendation', () => {
    expect(knownOutcome('not-an-outcome')).toBe('abstained');
    expect(checkWordLabel(check('review', ['not-an-outcome']))).toBe('Recommendation');
  });
});

describe('isNoGuidanceOutcome: the outcomes that carry the No guidance marker', () => {
  it('marks abstained, no-published-recommendation, no-guideline and unknown outcomes, and nothing else', () => {
    for (const outcome of ['abstained', 'no-published-recommendation', 'no-guideline', 'not-an-outcome']) expect(isNoGuidanceOutcome(outcome)).toBe(true);
    for (const outcome of ['shown', 'held']) expect(isNoGuidanceOutcome(outcome)).toBe(false);
  });
});
