import type { GenomicCheckWord, GenomicGene, GenomicProfileDto } from '@telesphoros/shared-types';
import { drugName } from '@/lib/genomicProfileDrugs';
import { GENE_COVERAGE_WORDS, untestedGenes } from '@/lib/genomicProfileWords';
import { checkWordLabel } from '@/lib/resultStatus';

export interface GeneDrugReference {
  rxcui: string;
  displayName: string;
  label: string;
  word: GenomicCheckWord | null;
}

export interface GeneCoverageEntry {
  gene: string;
  status: GenomicGene['status'] | 'not-tested';
  sourceGene?: GenomicGene;
  activeMedications: GeneDrugReference[];
  classPeers: GeneDrugReference[];
}

export interface GeneCoverageSummary {
  entries: GeneCoverageEntry[];
  counts: {
    resolved: number;
    conflict: number;
    notResolved: number;
    notTested: number;
  };
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Pure Spec 056 Slice 2 projection grouping confirmed gene results and untested required genes together with the current medications and
 * therapeutic class peers whose guidelines reference each gene. Preserves stored check words only; zero clinical inference.
 */
export function buildGeneCoverage(profile: GenomicProfileDto): GeneCoverageSummary {
  const knownByGene = new Map(profile.genes.map((gene) => [gene.gene, gene]));
  const untestedSet = new Set(untestedGenes(profile));
  for (const group of profile.classComparisons ?? []) {
    if (group.activeMedicationRxcuis.length === 0) continue;
    for (const peer of group.peers) {
      for (const gene of peer.genes) {
        if (!knownByGene.has(gene)) untestedSet.add(gene);
      }
    }
  }

  const orderedGenes = [...profile.genes.map((g) => g.gene).sort(byText), ...[...untestedSet].sort(byText)];
  const activeRxcuis = new Set(profile.medications.map((m) => m.rxcui));

  const entries: GeneCoverageEntry[] = orderedGenes.map((gene) => {
    const sourceGene = knownByGene.get(gene);
    const activeMedications: GeneDrugReference[] = profile.medications
      .filter((check) => check.results.some((result) => result.genes.includes(gene)))
      .map((check) => ({
        rxcui: check.rxcui,
        displayName: check.name ?? drugName(check.rxcui) ?? check.rxcui,
        label: checkWordLabel(check),
        word: check.word,
      }))
      .sort((a, b) => byText(a.displayName, b.displayName) || byText(a.rxcui, b.rxcui));

    const peerByRxcui = new Map<string, GeneDrugReference>();
    for (const group of profile.classComparisons ?? []) {
      const groupActive = group.activeMedicationRxcuis.length > 0;
      for (const peer of group.peers) {
        if (activeRxcuis.has(peer.rxcui)) continue;
        if (!peer.evaluatedInStoredReports && !groupActive) continue;
        if (!peer.genes.includes(gene)) continue;
        if (peerByRxcui.has(peer.rxcui)) continue;
        peerByRxcui.set(peer.rxcui, {
          rxcui: peer.rxcui,
          displayName: peer.displayName,
          label: peer.check ? checkWordLabel(peer.check) : GENE_COVERAGE_WORDS.notEvaluated,
          word: peer.check?.word ?? null,
        });
      }
    }
    const classPeers = [...peerByRxcui.values()].sort((a, b) => byText(a.displayName, b.displayName) || byText(a.rxcui, b.rxcui));

    return {
      gene,
      status: sourceGene ? sourceGene.status : 'not-tested',
      ...(sourceGene ? { sourceGene } : {}),
      activeMedications,
      classPeers,
    };
  });

  const counts = {
    resolved: entries.filter((e) => e.status === 'resolved').length,
    conflict: entries.filter((e) => e.status === 'conflict').length,
    notResolved: entries.filter((e) => e.status === 'not-resolved').length,
    notTested: entries.filter((e) => e.status === 'not-tested').length,
  };

  return { entries, counts };
}
