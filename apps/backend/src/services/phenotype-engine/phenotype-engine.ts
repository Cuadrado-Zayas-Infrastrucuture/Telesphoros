import { canonicalDiplotype, resolveDiplotypeAlleles, type GeneMapFile, type ReasonCode, splitDiplotype, toHundredths } from '@telesphoros/cpic-schema';

/** What turning a diplotype, carrier call, or activity value into a phenotype gives: a phenotype, or the reason it could not be done. */
export type PhenotypeMapping =
  | { status: 'determined'; gene: string; diplotype: string | null; phenotype: string; activityScore: number | null }
  | { status: 'unresolved'; gene: string; reasonCode: Extract<ReasonCode, 'malformed-diplotype' | 'allele-not-in-definitions' | 'no-phenotype-mapping' | 'no-gene-definition'> };

type UnresolvedReason = Extract<PhenotypeMapping, { status: 'unresolved' }>['reasonCode'];
const unresolvedOf = (gene: string, reasonCode: UnresolvedReason): PhenotypeMapping => ({ status: 'unresolved', gene, reasonCode });

function findRangePhenotype(
  ranges: ReadonlyArray<{ min: number; minInclusive: boolean; max: number; maxInclusive: boolean; phenotype: string }>,
  scoreHundredths: number,
): string | undefined {
  const row = ranges.find((range) => {
    const low = toHundredths(range.min);
    const high = toHundredths(range.max);
    return (scoreHundredths > low || (scoreHundredths === low && range.minInclusive)) && (scoreHundredths < high || (scoreHundredths === high && range.maxInclusive));
  });
  return row?.phenotype;
}

/**
 * Turns one gene's diplotype into a phenotype using that gene's tables. A pure function: no I/O,
 * no logging, no clock. It never guesses. Anything it cannot decide exactly comes back as
 * "unresolved" with a reason code, and the input value is never copied into a message.
 */
export function mapPhenotype(map: GeneMapFile, diplotype: string): PhenotypeMapping {
  // A gene reported as a phenotype or quantitative-activity has no diplotype allele tables.
  if (map.alleles === undefined || map.method === undefined) return unresolvedOf(map.gene, 'no-gene-definition');
  const { alleles, method } = map;

  if (!splitDiplotype(diplotype)) return unresolvedOf(map.gene, 'malformed-diplotype');
  const names = alleles.map((allele) => allele.name);
  const resolved = resolveDiplotypeAlleles(names, diplotype, method.type === 'activity-score' ? map.copyNumberSupport : undefined);
  if (!resolved) return unresolvedOf(map.gene, 'allele-not-in-definitions');

  const alleleA = alleles.find((allele) => allele.name === resolved.left.base)!;
  const alleleB = alleles.find((allele) => allele.name === resolved.right.base)!;
  const determined = (phenotype: string, activityScore: number | null): PhenotypeMapping => ({
    status: 'determined',
    gene: map.gene,
    diplotype: resolved.canonical,
    phenotype,
    activityScore,
  });

  switch (method.type) {
    case 'diplotype-table': {
      const row = method.rows.find((candidate) => canonicalDiplotype(names, candidate.diplotype) === resolved.canonical);
      return row ? determined(row.phenotype, null) : unresolvedOf(map.gene, 'no-phenotype-mapping');
    }
    case 'function-pair': {
      const pair = [alleleA.function, alleleB.function].sort();
      const row = method.rows.find((candidate) => {
        const rowPair = [...candidate.functions].sort();
        return rowPair[0] === pair[0] && rowPair[1] === pair[1];
      });
      return row ? determined(row.phenotype, null) : unresolvedOf(map.gene, 'no-phenotype-mapping');
    }
    case 'activity-score': {
      if (alleleA.activityValue === undefined || alleleB.activityValue === undefined) return unresolvedOf(map.gene, 'no-phenotype-mapping');
      const score = toHundredths(alleleA.activityValue) * resolved.left.copies + toHundredths(alleleB.activityValue) * resolved.right.copies;
      const phenotype = findRangePhenotype(method.ranges, score);
      return phenotype !== undefined ? determined(phenotype, score / 100) : unresolvedOf(map.gene, 'no-phenotype-mapping');
    }
    default:
      return unresolvedOf(map.gene, 'no-phenotype-mapping');
  }
}

/** Resolves an allele-carrier call (e.g. HLA-B*57:01 positive/negative) against a schema 1.4 `allele-carrier` map. */
export function mapCarrierPhenotype(map: GeneMapFile, allele: string, carrierState: 'positive' | 'negative'): PhenotypeMapping {
  if (!map.method) return unresolvedOf(map.gene, 'no-gene-definition');
  if (map.method.type !== 'allele-carrier' || !map.alleles) return unresolvedOf(map.gene, 'no-phenotype-mapping');
  if (!map.alleles.some((candidate) => candidate.name === allele)) return unresolvedOf(map.gene, 'allele-not-in-definitions');
  const row = map.method.rows.find((candidate) => candidate.allele === allele && candidate.carrierState === carrierState);
  return row ? { status: 'determined', gene: map.gene, diplotype: null, phenotype: row.phenotype, activityScore: null } : unresolvedOf(map.gene, 'no-phenotype-mapping');
}

/** Resolves a measured quantitative enzyme activity (e.g. G6PD U/g Hb) against a schema 1.4 `quantitative-activity` map. */
export function mapQuantitativeActivity(map: GeneMapFile, value: number, unit: string): PhenotypeMapping {
  if (!map.method) return unresolvedOf(map.gene, 'no-gene-definition');
  if (map.method.type !== 'quantitative-activity') return unresolvedOf(map.gene, 'no-phenotype-mapping');
  if (map.method.unit !== unit) return unresolvedOf(map.gene, 'no-phenotype-mapping');
  const phenotype = findRangePhenotype(map.method.ranges, toHundredths(value));
  return phenotype !== undefined ? { status: 'determined', gene: map.gene, diplotype: null, phenotype, activityScore: value } : unresolvedOf(map.gene, 'no-phenotype-mapping');
}
