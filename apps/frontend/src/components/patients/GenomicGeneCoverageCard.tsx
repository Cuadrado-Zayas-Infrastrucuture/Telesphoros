import { useId } from 'react';
import type { GenomicCheckWord } from '@telesphoros/shared-types';
import { GenomicContextNotices } from '@/components/patients/GenomicContextNotices';
import { GlossaryTerm } from '@/components/patients/GlossaryTerm';
import { when } from '@/lib/formatWhen';
import type { GeneCoverageEntry } from '@/lib/genomicGeneCoverage';
import { GENE_COVERAGE_WORDS, geneValue, PROFILE_WORDS } from '@/lib/genomicProfileWords';

const CHIP_ACCENT: Readonly<Partial<Record<GenomicCheckWord, string>>> = {
  review: 'border-l-4 border-l-primary',
  held: 'border-l-4 border-l-warning',
  // C2: a chip with no guidance gets the same border treatment in a neutral tone, not no border.
  'no-recommendation': 'border-l-4 border-l-border',
  'no-guideline-loaded': 'border-l-4 border-l-border',
};

function chipTone(word: GenomicCheckWord | null): string {
  return word ? (CHIP_ACCENT[word] ?? '') : '';
}

/**
 * Spec 056 Slice 2: one gene card in `By gene & panel coverage`, pairing confirmed/untested status and phenoconversion notices with the
 * active medications and evaluated class peers whose guidance references that gene.
 */
export function GenomicGeneCoverageCard({ entry }: { entry: GeneCoverageEntry }) {
  const id = useId();
  const headingId = `${id}-gene`;
  const sourceGene = entry.sourceGene;
  const value = sourceGene ? geneValue(sourceGene) : null;

  return (
    <li className="list-none">
      <section aria-labelledby={headingId} className="flex h-full flex-col gap-3 rounded-lg border border-border bg-panel p-4">
        <div className="flex flex-col gap-1">
          <h4 id={headingId} className="font-semibold">
            {entry.gene}
          </h4>
          {entry.status === 'not-tested' ? (
            <>
              <p className="font-medium text-warning">
                <GlossaryTerm text={PROFILE_WORDS.notTested} />
              </p>
              <p className="text-sm text-muted-foreground">{PROFILE_WORDS.notTestedDetail}</p>
            </>
          ) : (
            <>
              <p className={entry.status === 'conflict' ? 'font-medium text-warning' : 'font-medium'}>
                {value ? <GlossaryTerm text={value} /> : entry.status === 'conflict' ? GENE_COVERAGE_WORDS.conflictNote : <GlossaryTerm text={PROFILE_WORDS.notResolved} />}
              </p>
              {!value && entry.status !== 'conflict' && <p className="text-sm text-muted-foreground">{PROFILE_WORDS.notResolvedDetail}</p>}
              {sourceGene?.sources.map((source) => (
                <p key={source.evaluationId} className="text-sm text-muted-foreground">
                  Evaluated {when(source.evaluatedAt)}. {PROFILE_WORDS.confirmed}.
                </p>
              ))}
              {sourceGene && <GenomicContextNotices notices={sourceGene.contextNotices} place="card" />}
            </>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-divider pt-2 text-sm">
          {entry.activeMedications.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="font-medium text-foreground">{GENE_COVERAGE_WORDS.activeMedsHeading}</p>
              <ul className="flex flex-wrap gap-2">
                {entry.activeMedications.map((med) => (
                  <li key={med.rxcui} className={`rounded border border-border bg-surface px-2.5 py-1 text-foreground ${chipTone(med.word)}`}>
                    {med.displayName} — {med.label}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {entry.classPeers.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="font-medium text-muted-foreground">{GENE_COVERAGE_WORDS.classPeersHeading}</p>
              <ul className="flex flex-wrap gap-2">
                {entry.classPeers.map((peer) => (
                  <li key={peer.rxcui} className={`rounded border border-divider bg-background px-2.5 py-1 text-muted-foreground ${chipTone(peer.word)}`}>
                    {peer.displayName} — {peer.label}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {entry.activeMedications.length === 0 && entry.classPeers.length === 0 && <p className="text-muted-foreground">{GENE_COVERAGE_WORDS.noDrugRefs}</p>}
        </div>
      </section>
    </li>
  );
}
