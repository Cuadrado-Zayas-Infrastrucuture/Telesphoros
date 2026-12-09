import { drugPresentation, type EvaluationSummaryDto, type GenomicCheck, type GenomicGene, type GenomicSimulation } from '@telesphoros/shared-types';
import { citationView } from '@/lib/citationView';
import { checkSentence, geneValue, noticeSentence, noticeSourceLine, noticeTerm } from '@/lib/genomicProfileWords';
import { checkWordLabel, outcomeLabel, showsWording, wordLabel } from '@/lib/resultStatus';

const NOT_APPROVED = 'Not approved for clinical use.';
const MAX_DECISION_BASIS_CHARS = 700;

function formatCitationBrief(citation: unknown): string | null {
  const view = citationView(citation);
  if (!view) return null;
  const parts: string[] = [];
  if (view.guideline) parts.push(`${view.guideline}${view.version ? ` v${view.version}` : ''}`);
  const loc = view.location ? [view.location.table, view.location.row, view.location.column].filter(Boolean).join(', ') : '';
  if (loc) parts.push(loc);
  return parts.length > 0 ? parts.join(' — ') : null;
}

/**
 * Deterministic, paste-ready verified PGx basis summary for a medication check row (Slice 4).
 * Quotes only verified deterministic fields (gene values, exact CPIC wording, fixed hold reasons, citations, phenoconversion notices).
 * Never rewords guidance, never lifts holds, and never uses reassuring phrases.
 */
export function formatCheckBasis(check: GenomicCheck, name: string, genes: readonly GenomicGene[]): string {
  const lines: string[] = [`PGx basis — ${name}: ${checkWordLabel(check)}`];

  const usedGeneNames = [...new Set(check.results.flatMap((result) => result.genes))];
  const geneSummaries = usedGeneNames
    .map((geneName) => {
      const gene = genes.find((entry) => entry.gene === geneName);
      const value = gene ? geneValue(gene) : null;
      return value ? `${geneName}: ${value}` : geneName;
    })
    .filter(Boolean);
  if (geneSummaries.length > 0) lines.push(`Genes: ${geneSummaries.join('; ')}`);

  const sentence = checkSentence(check);
  if (sentence) lines.push(`${sentence.message}${sentence.nextStep ? ` ${sentence.nextStep}` : ''}`);

  for (const result of check.results.filter(showsWording)) {
    if (result.recommendationText) lines.push(`CPIC recommendation: "${result.recommendationText}"`);
    if (result.strength) lines.push(`Strength: ${result.strength}`);
    const cite = formatCitationBrief(result.citation);
    if (cite) lines.push(`Source: ${cite}`);
  }

  if (check.contextNotices && check.contextNotices.length > 0) {
    for (const notice of check.contextNotices) {
      lines.push(`Context notice: ${noticeSentence(notice, 'row', check.rxcui)}`);
    }
  }

  if (check.knowledgeChanged) {
    lines.push('Guidelines changed since this result was made.');
  }

  lines.push(NOT_APPROVED);
  return lines.join('\n');
}

/**
 * Deterministic verified PGx basis summary for inserting into a DecisionForm note (Slice 4).
 * Capped so clinicians retain space within the 1,000-character decision note field.
 */
export function formatStoredResultBasis(evaluation: EvaluationSummaryDto, result: EvaluationSummaryDto['results'][number]): string {
  const drug = drugPresentation({ name: result.drug }).displayName;
  const parts: string[] = [`PGx basis: ${drug} — ${outcomeLabel(result.outcome)}.`];

  const phenotypes = result.genes
    .map((geneName) => {
      const state = evaluation.geneStates.find((entry) => entry.gene === geneName);
      return state?.phenotype ? `${geneName}: ${state.phenotype}` : geneName;
    })
    .filter(Boolean);
  if (phenotypes.length > 0) parts.push(`Genes: ${phenotypes.join(', ')}.`);

  const cite = formatCitationBrief(result.citation);
  if (cite) parts.push(`Source: ${cite}.`);

  parts.push(`Knowledge: ${evaluation.knowledgeSetId}.`);
  parts.push(NOT_APPROVED);

  const combined = parts.join(' ');
  return combined.length <= MAX_DECISION_BASIS_CHARS ? combined : `${combined.slice(0, MAX_DECISION_BASIS_CHARS - 1)}…`;
}

/**
 * Deterministic, paste-ready summary for a Spec 064 phenoconversion what-if scenario. Always stamped as hypothetical and unsaved;
 * quotes only factual FDA strong/moderate modifier entries and stored CPIC words.
 */
export function formatWhatIfBasis(simulation: GenomicSimulation, modifiersLoaded: boolean): string {
  const lines: string[] = ['Hypothetical scenario — not saved. Based on FDA strong/moderate modifier list only.'];
  if (!modifiersLoaded) {
    lines.push('Medication modifiers are not checked yet in this environment.');
  }

  for (const diff of simulation.geneDiffs) {
    for (const notice of diff.addedNotices) {
      lines.push(`Added notice (${diff.gene}): ${noticeTerm(notice.medication.name, notice)} ${noticeSourceLine(notice)}`);
    }
    for (const notice of diff.removedNotices) {
      lines.push(`Removed in sandbox (${diff.gene}): ${noticeTerm(notice.medication.name, notice)}`);
    }
    for (const notice of diff.remainingNotices) {
      lines.push(`Remaining notice (${diff.gene}): ${noticeTerm(notice.medication.name, notice)}`);
    }
  }

  for (const med of simulation.medicationDiffs) {
    if (med.scenarioState === 'simulated-add') {
      lines.push(`Simulated addition — ${med.name ?? med.rxcui}: ${wordLabel(med.word)}`);
    } else if (med.scenarioState === 'simulated-stop') {
      lines.push(`Simulated stop — ${med.name ?? med.rxcui}`);
    }
  }

  lines.push(NOT_APPROVED);
  return lines.join('\n');
}
