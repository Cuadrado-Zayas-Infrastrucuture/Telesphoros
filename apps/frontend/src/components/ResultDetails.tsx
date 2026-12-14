import type { ReactNode } from 'react';
import type { EvaluationDto } from '@telesphoros/shared-types';
import { OutcomeBadge } from '@/components/OutcomeBadge';
import { isNoGuidanceOutcome, NO_GUIDANCE_MARKER, reasonMessage, showsWording } from '@/lib/resultStatus';
import { ResultSource } from './ResultSource';

type Result = EvaluationDto['results'][number];
type GeneState = EvaluationDto['geneStates'][number];

/**
 * One result's body, shared by the assessment and the stored results: the outcome in plain words, the phenotype it rests on, its wording
 * and where that wording comes from (both folded behind "View result text (not current)" when the evaluation is not current), and the raw
 * codes and the citation as stored under "Technical details (audit provenance)" (specs/038 D5). Guideline wording is shown only for an outcome that carries it
 * (`showsWording`).
 */
export function ResultDetails({
  result,
  geneStates,
  fold,
  provenance,
  source: withSource = true,
  lead = true,
}: {
  result: Result;
  geneStates: readonly GeneState[];
  fold: boolean;
  provenance: ReactNode;
  /** False where the source is shown in an evidence panel beside the result (the patient page), so it is not shown twice. */
  source?: boolean;
  /** False where the outcome and the phenotype are already in the result's row above this body. */
  lead?: boolean;
}) {
  const genes = result.genes.map((gene) => geneStates.find((state) => state.gene === gene) ?? { gene, phenotype: null, diplotype: null, activityScore: null });
  const reason = reasonMessage(result);
  const wording = showsWording(result) && (result.recommendationText || result.implication) && (
    <>
      {result.recommendationText && <p className="whitespace-pre-wrap wrap-anywhere">{result.recommendationText}</p>}
      {result.implication && <p className="text-sm wrap-anywhere">{result.implication}</p>}
    </>
  );
  // The source is read with the wording it supports, and only for an outcome that carries wording.
  const source = withSource && showsWording(result) && result.citation ? <ResultSource citation={result.citation} strength={result.strength} /> : null;
  return (
    <>
      {lead && (
        <div className="flex flex-col items-start gap-1">
          <OutcomeBadge outcome={result.outcome} />
          {isNoGuidanceOutcome(result.outcome) && <p className="text-sm font-medium text-foreground">{NO_GUIDANCE_MARKER}</p>}
        </div>
      )}
      {reason && <p className="text-sm">{reason}</p>}
      {lead && genes.length > 0 && (
        <p className="text-sm">
          {genes.map((gene, index) => (
            <span key={gene.gene}>
              {index > 0 && ' · '}
              <span>{gene.phenotype ? `${gene.gene}: ${gene.phenotype}` : gene.gene}</span>
            </span>
          ))}
        </p>
      )}
      {(wording || source) &&
        (fold ? (
          <details>
            <summary className="flex min-h-control cursor-pointer items-center text-sm">View result text (not current)</summary>
            <div className="flex flex-col gap-1">
              {wording}
              {source}
            </div>
          </details>
        ) : (
          <>
            {wording}
            {source}
          </>
        ))}
      <details>
        <summary className="flex min-h-control cursor-pointer items-center text-sm">Technical details (audit provenance)</summary>
        <div className="flex flex-col gap-1 text-xs wrap-anywhere">
          <p>Audit provenance for this result: identifiers for tracing where it came from, not guidance.</p>
          <p>
            Outcome code: {result.outcome}
            {result.reasonCode ? ` · Reason code: ${result.reasonCode}` : ''}
          </p>
          {genes
            .filter((gene) => gene.diplotype || gene.activityScore)
            .map((gene) => (
              <p key={gene.gene}>
                {gene.gene} {[gene.diplotype && `diplotype ${gene.diplotype}`, gene.activityScore && `activity score ${gene.activityScore}`].filter(Boolean).join(', ')}
              </p>
            ))}
          {provenance}
          {result.strength && <p>Recorded strength: {result.strength}</p>}
          {result.citation && (
            <>
              <p>Saved citation:</p>
              <pre className="whitespace-pre-wrap wrap-anywhere">{JSON.stringify(result.citation, null, 2)}</pre>
            </>
          )}
        </div>
      </details>
    </>
  );
}
