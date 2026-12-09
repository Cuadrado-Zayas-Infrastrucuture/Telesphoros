import { describe, expect, it } from 'vitest';
import { genomicProfileQuerySchema, genomicSimulationSchema } from './genomic-profile';

describe('genomicProfileQuerySchema (Spec 044 + Spec 064 what-if simulation)', () => {
  it('parses optional addRxcui (1..5) and stopRxcui (1..10) comma-separated RxNorm ids into arrays', () => {
    expect(genomicProfileQuerySchema.parse({})).toEqual({});
    expect(genomicProfileQuerySchema.parse({ addRxcui: '42355,7646', stopRxcui: '32937' })).toEqual({
      addRxcui: ['42355', '7646'],
      stopRxcui: ['32937'],
    });
  });

  it('rejects synthetic ids, malformed ids, duplicates, empty segments, and counts beyond bounds', () => {
    const bad = [
      { addRxcui: '' },
      { addRxcui: 'syn-rxcui-1' },
      { addRxcui: '0123' },
      { addRxcui: '111,111' },
      { addRxcui: '1,2,3,4,5,6' },
      { stopRxcui: '1,2,3,4,5,6,7,8,9,10,11' },
      { stopRxcui: '111,,222' },
      { unknown: '1' },
    ];
    for (const input of bad) {
      expect(genomicProfileQuerySchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
    }
  });

  it('validates strict simulation diff payloads and rejects unknown keys', () => {
    const valid = {
      addedRxcuis: ['42355'],
      stoppedRxcuis: ['32937'],
      geneDiffs: [{ gene: 'GENEA', addedNotices: [], removedNotices: [], remainingNotices: [] }],
      medicationDiffs: [
        {
          rxcui: '42355',
          name: 'fluvoxamine',
          scenarioState: 'simulated-add',
          word: 'no-guideline-loaded',
          addedNotices: [],
          removedNotices: [],
          remainingNotices: [],
        },
      ],
    };
    expect(genomicSimulationSchema.parse(valid)).toEqual(valid);
    expect(genomicSimulationSchema.safeParse({ ...valid, extra: true }).success).toBe(false);
  });
});
