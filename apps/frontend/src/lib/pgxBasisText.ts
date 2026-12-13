import {
  CDR_CODE_LABELS,
  drugPresentation,
  type ClinicianDecisionHistoryDto,
  type EvaluationSummaryDto,
  type GenomicCheck,
  type GenomicGene,
  type GenomicSimulation,
} from '@telesphoros/shared-types';
import { citationView } from '@/lib/citationView';
import { currentDecisionEntry, decisionLabels, type DecisionNoteLoad } from '@/lib/clinicianDecisions';
import { clinicianLabel } from '@/lib/clinicianLabel';
import { checkSentence, geneValue, noticeSentence, noticeSourceLine, noticeTerm } from '@/lib/genomicProfileWords';
import { checkWordLabel, outcomeLabel, showsWording, wordLabel } from '@/lib/resultStatus';

const NOT_APPROVED = 'Not approved for clinical use.';
const MAX_DECISION_BASIS_CHARS = 700;

export function formatCitationBrief(citation: unknown): string | null {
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
 * Deterministic, paste-ready decision record for one stored result (workflow #13 first slice).
 * Quotes only stored fields and the product's fixed words: the current decision (the surviving head — a withdrawn
 * entry never appears as current), the note the panel already read, and the verified PGx basis.
 * Returns null while the note is still loading: the record would be incomplete, so the panel disables the copy
 * button until it is ready.
 */
export function formatDecisionRecord(
  evaluation: EvaluationSummaryDto,
  result: EvaluationSummaryDto['results'][number],
  history: ClinicianDecisionHistoryDto,
  actor: string,
  note: DecisionNoteLoad,
): string | null {
  if (note.status === 'loading') return null;
  const drug = drugPresentation({ name: result.drug }).displayName;
  const lines: string[] = [`Decision record — ${drug} — ${outcomeLabel(result.outcome)}.`];
  const current = currentDecisionEntry(history);
  if (!current?.response) {
    lines.push('No decision recorded.');
  } else {
    lines.push(`Current decision: ${decisionLabels[current.response]}.`);
    const codes = current.detailCodes.map((code) => CDR_CODE_LABELS[code]).join(' · ');
    const second = [codes, current.reviewBy ? `Review by ${current.reviewBy}` : ''].filter(Boolean).join(' · ');
    if (second) lines.push(`${second}.`);
    lines.push(`Recorded ${new Date(current.createdAt).toLocaleString()} · ${clinicianLabel(current.createdBy, actor, 'You')}.`);
    if (current.note) {
      if (note.status === 'failed') lines.push('Note could not be loaded.');
      else if (note.status === 'ready') lines.push(note.redacted ? 'Note redacted.' : `Note: ${note.body}`);
    }
  }
  // The basis already ends with the footer; strip it there so the record carries it once, as its own last line.
  const basis = formatStoredResultBasis(evaluation, result);
  lines.push(basis.endsWith(` ${NOT_APPROVED}`) ? basis.slice(0, -(NOT_APPROVED.length + 1)) : basis);
  lines.push(NOT_APPROVED);
  return lines.join('\n');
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
