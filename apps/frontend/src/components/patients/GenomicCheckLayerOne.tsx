import { Fragment } from 'react';
import type { GenomicCheckResult, GenomicGene } from '@telesphoros/shared-types';
import { GlossaryTerm } from '@/components/patients/GlossaryTerm';
import { becauseClauses, LIST_WORDS } from '@/lib/genomicProfileWords';

/**
 * Layer 1 for one result whose wording comes from a verified cell: the recommendation quoted, its strength, and the gene it rests on. The
 * gene's value and the word Strength open their glossary entries when they have one (spec 044 slice B part 2; F5, signed 2026-12-14).
 */
export function GenomicCheckLayerOne({ result, genes, review = false }: { review?: boolean; result: GenomicCheckResult; genes: readonly GenomicGene[] }) {
  const clauses = becauseClauses(result, genes);
  const reason = (
    <>
      {review && clauses.length > 0 && <p className="text-sm font-semibold">{LIST_WORDS.why}</p>}
      {clauses.length > 0 && (
        <p className="text-sm">
          {'Because '}
          {clauses.map((clause, index) => (
            <Fragment key={clause.gene}>
              {index > 0 && ' and '}
              {`${clause.gene} is `}
              <GlossaryTerm text={clause.value} />
            </Fragment>
          ))}
          {" in this patient's report."}
        </p>
      )}
    </>
  );
  return (
    <div className="flex flex-col gap-1">
      {review && reason}
      {review && result.recommendationText && <p className="mt-1 text-sm font-semibold">{LIST_WORDS.wording}</p>}
      {result.recommendationText && <blockquote className="rounded-md bg-muted px-3 py-2 whitespace-pre-line">{result.recommendationText}</blockquote>}
      {result.strength && (
        <p className="text-sm">
          <GlossaryTerm text="Strength" />: {result.strength}
        </p>
      )}
      {!review && reason}
    </div>
  );
}
