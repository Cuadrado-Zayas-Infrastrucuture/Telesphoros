import { z } from 'zod';

const rxcuiSchema = z.string().regex(/^[1-9][0-9]*$/);
const geneSymbolSchema = z.string().regex(/^[A-Z0-9-]+$/);

/**
 * Spec 056: a canonical RxNorm ingredient (`tty: 'IN'`) within a curated clinical class. Matching uses `rxcui` only (D3); `requiredGenesHint`
 * is advisory for coverage gap checks when stored reports did not evaluate this drug, and never replaces a stored result.
 */
export const therapeuticClassDrugSchema = z.strictObject({
  rxcui: rxcuiSchema,
  name: z.string().min(1).max(300),
  displayName: z.string().min(1).max(300),
  requiredGenesHint: z.array(geneSymbolSchema).min(1).max(4).optional(),
});
export type TherapeuticClassDrug = z.infer<typeof therapeuticClassDrugSchema>;

export const therapeuticClassSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/),
    label: z.string().min(1).max(80),
    atcPrefix: z
      .string()
      .regex(/^[A-Z][0-9A-Z]{2,4}$/)
      .optional(),
    sourceCitation: z.string().min(1).max(300),
    drugs: z.array(therapeuticClassDrugSchema).min(2),
  })
  .superRefine((group, ctx) => {
    const seen = new Set<string>();
    for (const drug of group.drugs) {
      if (seen.has(drug.rxcui)) {
        ctx.addIssue({ code: 'custom', message: `Duplicate RxCUI ${drug.rxcui} in class "${group.id}".` });
      }
      seen.add(drug.rxcui);
    }
  });
export type TherapeuticClass = z.infer<typeof therapeuticClassSchema>;

export const therapeuticClassCatalogSchema = z.array(therapeuticClassSchema).superRefine((classes, ctx) => {
  const ids = new Set<string>();
  for (const group of classes) {
    if (ids.has(group.id)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate therapeutic class id "${group.id}".` });
    }
    ids.add(group.id);
  }
});

/**
 * Curated starter catalog of high-volume PGx therapeutic classes anchored to WHO ATC groupings and CPIC guideline drugs. Every `rxcui`,
 * `name`, and `displayName` matches `BUNDLED_DRUG_LIST` (`tty: 'IN'`).
 */
const RAW_THERAPEUTIC_CLASSES: readonly TherapeuticClass[] = [
  {
    id: 'antiplatelets-p2y12',
    label: 'Antiplatelets (P2Y12 inhibitors)',
    atcPrefix: 'B01AC',
    sourceCitation: 'WHO ATC B01AC; CPIC Clopidogrel / CYP2C19 Guideline (2022)',
    drugs: [
      { rxcui: '32968', name: 'clopidogrel', displayName: 'clopidogrel', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '613391', name: 'prasugrel', displayName: 'prasugrel' },
      { rxcui: '1116632', name: 'ticagrelor', displayName: 'ticagrelor' },
    ],
  },
  {
    id: 'fluoropyrimidines',
    label: 'Fluoropyrimidines',
    atcPrefix: 'L01BC',
    sourceCitation: 'WHO ATC L01BC; CPIC Fluoropyrimidines / DPYD Guideline (2017 update)',
    drugs: [
      { rxcui: '194000', name: 'capecitabine', displayName: 'capecitabine', requiredGenesHint: ['DPYD'] },
      { rxcui: '4492', name: 'fluorouracil', displayName: 'fluorouracil', requiredGenesHint: ['DPYD'] },
    ],
  },
  {
    id: 'nsaids',
    label: 'NSAIDs',
    atcPrefix: 'M01A',
    sourceCitation: 'WHO ATC M01A; CPIC NSAIDs / CYP2C9 Guideline (2020)',
    drugs: [
      { rxcui: '140587', name: 'celecoxib', displayName: 'celecoxib', requiredGenesHint: ['CYP2C9'] },
      { rxcui: '5640', name: 'ibuprofen', displayName: 'ibuprofen', requiredGenesHint: ['CYP2C9'] },
      { rxcui: '41493', name: 'meloxicam', displayName: 'meloxicam', requiredGenesHint: ['CYP2C9'] },
      { rxcui: '8356', name: 'piroxicam', displayName: 'piroxicam', requiredGenesHint: ['CYP2C9'] },
    ],
  },
  {
    id: 'opioids',
    label: 'Opioid analgesics',
    atcPrefix: 'N02A',
    sourceCitation: 'WHO ATC N02A; CPIC Opioids / CYP2D6 Guideline (2021)',
    drugs: [
      { rxcui: '2670', name: 'codeine', displayName: 'codeine', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '5489', name: 'hydrocodone', displayName: 'hydrocodone', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '3423', name: 'hydromorphone', displayName: 'HYDROmorphone' },
      { rxcui: '7052', name: 'morphine', displayName: 'morphine' },
      { rxcui: '7804', name: 'oxycodone', displayName: 'oxycodone', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '10689', name: 'tramadol', displayName: 'traMADol', requiredGenesHint: ['CYP2D6'] },
    ],
  },
  {
    id: 'ppis',
    label: 'Proton pump inhibitors (PPIs)',
    atcPrefix: 'A02BC',
    sourceCitation: 'WHO ATC A02BC; CPIC Proton Pump Inhibitors / CYP2C19 Guideline (2020)',
    drugs: [
      { rxcui: '816346', name: 'dexlansoprazole', displayName: 'dexlansoprazole', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '283742', name: 'esomeprazole', displayName: 'esomeprazole', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '17128', name: 'lansoprazole', displayName: 'lansoprazole', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '7646', name: 'omeprazole', displayName: 'omeprazole', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '40790', name: 'pantoprazole', displayName: 'pantoprazole', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '114979', name: 'rabeprazole', displayName: 'rabeprazole', requiredGenesHint: ['CYP2C19'] },
    ],
  },
  {
    id: 'ssris',
    label: 'SSRIs',
    atcPrefix: 'N06AB',
    sourceCitation: 'WHO ATC N06AB; CPIC SSRIs & SNRIs / CYP2D6, CYP2C19, CYP2B6 Guideline (2023)',
    drugs: [
      { rxcui: '2556', name: 'citalopram', displayName: 'citalopram', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '321988', name: 'escitalopram', displayName: 'escitalopram', requiredGenesHint: ['CYP2C19'] },
      { rxcui: '4493', name: 'fluoxetine', displayName: 'fluoxetine', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '42355', name: 'fluvoxamine', displayName: 'fluvoxamine', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '32937', name: 'paroxetine', displayName: 'paroxetine', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '36437', name: 'sertraline', displayName: 'sertraline', requiredGenesHint: ['CYP2C19', 'CYP2B6'] },
    ],
  },
  {
    id: 'statins',
    label: 'Statins (HMG-CoA reductase inhibitors)',
    atcPrefix: 'C10AA',
    sourceCitation: 'WHO ATC C10AA; CPIC Statins / SLCO1B1, ABCG2, CYP2C9 Guideline (2022)',
    drugs: [
      { rxcui: '83367', name: 'atorvastatin', displayName: 'atorvastatin', requiredGenesHint: ['SLCO1B1'] },
      { rxcui: '41127', name: 'fluvastatin', displayName: 'fluvastatin', requiredGenesHint: ['SLCO1B1', 'CYP2C9'] },
      { rxcui: '6472', name: 'lovastatin', displayName: 'lovastatin', requiredGenesHint: ['SLCO1B1'] },
      { rxcui: '861634', name: 'pitavastatin', displayName: 'pitavastatin', requiredGenesHint: ['SLCO1B1'] },
      { rxcui: '42463', name: 'pravastatin', displayName: 'pravastatin', requiredGenesHint: ['SLCO1B1'] },
      { rxcui: '301542', name: 'rosuvastatin', displayName: 'rosuvastatin', requiredGenesHint: ['SLCO1B1', 'ABCG2'] },
      { rxcui: '36567', name: 'simvastatin', displayName: 'simvastatin', requiredGenesHint: ['SLCO1B1'] },
    ],
  },
  {
    id: 'tcas',
    label: 'Tricyclic antidepressants (TCAs)',
    atcPrefix: 'N06AA',
    sourceCitation: 'WHO ATC N06AA; CPIC Tricyclic Antidepressants / CYP2D6 & CYP2C19 Guideline (2016)',
    drugs: [
      { rxcui: '704', name: 'amitriptyline', displayName: 'amitriptyline', requiredGenesHint: ['CYP2D6', 'CYP2C19'] },
      { rxcui: '2597', name: 'clomipramine', displayName: 'clomiPRAMINE', requiredGenesHint: ['CYP2D6', 'CYP2C19'] },
      { rxcui: '3247', name: 'desipramine', displayName: 'desipramine', requiredGenesHint: ['CYP2D6'] },
      { rxcui: '3638', name: 'doxepin', displayName: 'doxepin', requiredGenesHint: ['CYP2D6', 'CYP2C19'] },
      { rxcui: '5691', name: 'imipramine', displayName: 'imipramine', requiredGenesHint: ['CYP2D6', 'CYP2C19'] },
      { rxcui: '7531', name: 'nortriptyline', displayName: 'nortriptyline', requiredGenesHint: ['CYP2D6'] },
    ],
  },
  {
    id: 'thiopurines',
    label: 'Thiopurines',
    atcPrefix: 'L04AX',
    sourceCitation: 'WHO ATC L04AX; CPIC Thiopurines / TPMT & NUDT15 Guideline (2018)',
    drugs: [
      { rxcui: '1256', name: 'azathioprine', displayName: 'azathioprine', requiredGenesHint: ['TPMT', 'NUDT15'] },
      { rxcui: '103', name: 'mercaptopurine', displayName: 'mercaptopurine', requiredGenesHint: ['TPMT', 'NUDT15'] },
      { rxcui: '10485', name: 'thioguanine', displayName: 'thioguanine', requiredGenesHint: ['TPMT', 'NUDT15'] },
    ],
  },
];

export const BUNDLED_THERAPEUTIC_CLASSES: readonly TherapeuticClass[] = therapeuticClassCatalogSchema.parse(RAW_THERAPEUTIC_CLASSES);
