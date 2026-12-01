import { describe, expect, it } from 'vitest';
import { BUNDLED_DRUG_LIST } from './drug-list-data';
import { BUNDLED_THERAPEUTIC_CLASSES, therapeuticClassCatalogSchema } from './therapeutic-classes';

describe('therapeutic class catalog (Spec 056)', () => {
  it('satisfies the strict catalog schema with unique class ids and RxCUIs per class', () => {
    const parsed = therapeuticClassCatalogSchema.parse(BUNDLED_THERAPEUTIC_CLASSES);
    expect(parsed.length).toBeGreaterThanOrEqual(8);
  });

  it('matches bundled RxNorm IN entries verbatim by rxcui, name, and displayName', () => {
    const byRxcui = new Map(BUNDLED_DRUG_LIST!.entries.map((entry) => [entry.rxcui, entry]));
    for (const group of BUNDLED_THERAPEUTIC_CLASSES) {
      for (const drug of group.drugs) {
        const bundled = byRxcui.get(drug.rxcui);
        expect(bundled, `${group.id}: missing RxCUI ${drug.rxcui}`).toBeDefined();
        expect(bundled!.tty).toBe('IN');
        expect(drug.name).toBe(bundled!.name);
        expect(drug.displayName).toBe(bundled!.displayName);
      }
    }
  });

  it('rejects unknown fields, malformed RxCUIs, duplicate class ids, and duplicate drugs within a class', () => {
    const sample = BUNDLED_THERAPEUTIC_CLASSES[0]!;
    expect(therapeuticClassCatalogSchema.safeParse([{ ...sample, extra: 'nope' }]).success).toBe(false);
    expect(therapeuticClassCatalogSchema.safeParse([sample, sample]).success).toBe(false);
    expect(
      therapeuticClassCatalogSchema.safeParse([
        {
          ...sample,
          drugs: [sample.drugs[0]!, sample.drugs[0]!],
        },
      ]).success,
    ).toBe(false);
    expect(
      therapeuticClassCatalogSchema.safeParse([
        {
          ...sample,
          drugs: [{ ...sample.drugs[0]!, rxcui: 'syn-rxcui-x' }, sample.drugs[1]!],
        },
      ]).success,
    ).toBe(false);
  });

  it('contains zero reassuring clinical claims in labels, citations, or identifiers', () => {
    const serialized = JSON.stringify(BUNDLED_THERAPEUTIC_CLASSES);
    expect(serialized).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
  });
});
