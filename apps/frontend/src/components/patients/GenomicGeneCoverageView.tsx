import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicGeneCoverageCard } from '@/components/patients/GenomicGeneCoverageCard';
import { buildGeneCoverage } from '@/lib/genomicGeneCoverage';
import { GENE_COVERAGE_WORDS, PROFILE_WORDS } from '@/lib/genomicProfileWords';

/**
 * Spec 056 Slice 2: `By gene & panel coverage` view pairing confirmed gene status and untested-gene gaps with the medications and class
 * peers that reference each gene.
 */
export function GenomicGeneCoverageView({ profile }: { profile: GenomicProfileDto }) {
  const { entries, counts } = buildGeneCoverage(profile);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border border-divider bg-surface p-4">
        <h3 id="gene-coverage-summary-heading" className="font-semibold">
          {GENE_COVERAGE_WORDS.summaryHeading}
        </h3>
        <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <li className="rounded border border-divider bg-panel px-3 py-2 font-medium">
            {GENE_COVERAGE_WORDS.resolvedCount}: {counts.resolved}
          </li>
          <li className="rounded border border-divider bg-panel px-3 py-2 font-medium text-warning">
            {GENE_COVERAGE_WORDS.conflictCount}: {counts.conflict}
          </li>
          <li className="rounded border border-divider bg-panel px-3 py-2 font-medium">
            {GENE_COVERAGE_WORDS.notResolvedCount}: {counts.notResolved}
          </li>
          <li className="rounded border border-divider bg-panel px-3 py-2 font-medium">
            {GENE_COVERAGE_WORDS.notTestedCount}: {counts.notTested}
          </li>
        </ul>
      </div>

      <div className="flex flex-col gap-3">
        <h3 id="gene-coverage-list-heading" className="font-semibold">
          {GENE_COVERAGE_WORDS.genesHeading}
        </h3>
        {entries.length === 0 ? (
          <p className="text-sm">{PROFILE_WORDS.noGenes}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {entries.map((entry) => (
              <GenomicGeneCoverageCard key={entry.gene} entry={entry} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
