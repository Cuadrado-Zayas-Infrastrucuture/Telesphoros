import { CDR_CODE_LABELS, drugPresentation, type ClinicianDecisionHistoryDto, type EvaluationSummaryDto, type FollowupDto } from '@telesphoros/shared-types';
import { currentDecisionEntry, decisionLabels, type DecisionNoteLoad } from '@/lib/clinicianDecisions';
import { clinicianLabel } from '@/lib/clinicianLabel';
import { formatCitationBrief, formatStoredResultBasis } from '@/lib/pgxBasisText';
import { evaluationStanding, isNoGuidanceOutcome, NO_GUIDANCE_MARKER, outcomeLabel, reasonMessage } from '@/lib/resultStatus';
import type { Words } from '@/lib/words/defineWords';
import type { HANDOVER_WORDS } from '@/lib/words/patient';

export type HandoverWords = Words<typeof HANDOVER_WORDS.en>;

/**
 * What the handover knows about one result's decision: `off` where decisions are not switched on in this environment
 * (synthetic staging — every decision section then reads "No decision recorded"), `failed` where the history read
 * failed and is named as such, or the loaded history with its note read.
 */
export type HandoverDecision = { kind: 'off' } | { kind: 'failed' } | { kind: 'loaded'; history: ClinicianDecisionHistoryDto; note: DecisionNoteLoad };

export interface HandoverInput {
  /** The patient's synthetic label, never a name. */
  label: string;
  /** The moment the text was assembled, labelled as generation time, not a clinical event. */
  generatedAt: Date;
  /** The signed-in member's id, shown through `clinicianLabel` like every other actor in the document. */
  actor: string;
  /** The results list's first page; only current evaluations are quoted (D-3), in list order. */
  evaluations: readonly EvaluationSummaryDto[];
  /** Per current result id. A result with no entry reads as no decision recorded. */
  decisions: ReadonlyMap<string, HandoverDecision>;
  /** True where the results list has more pages than the one read. */
  moreResults: boolean;
  /** The follow-ups list's first page; one line per thread, its latest entry only. */
  followups: readonly FollowupDto[];
  /** True where the follow-ups list has more pages than the one read. */
  moreFollowups: boolean;
  words: HandoverWords;
}

function decisionLines(decision: HandoverDecision | undefined, actor: string, words: HandoverWords): string[] {
  if (!decision || decision.kind === 'off') return ['No decision recorded.'];
  if (decision.kind === 'failed') return [words.decisionFailed];
  // The surviving head only (D-4): a withdrawn entry never appears, and the full history stays in the panel.
  const current = currentDecisionEntry(decision.history);
  if (!current?.response) return ['No decision recorded.'];
  const lines = [`Current decision: ${decisionLabels[current.response]}.`];
  const codes = current.detailCodes.map((code) => CDR_CODE_LABELS[code]).join(' · ');
  const second = [codes, current.reviewBy ? `Review by ${current.reviewBy}` : ''].filter(Boolean).join(' · ');
  if (second) lines.push(`${second}.`);
  lines.push(`Recorded ${new Date(current.createdAt).toLocaleString()} · ${clinicianLabel(current.createdBy, actor, 'You')}.`);
  if (current.note) {
    if (decision.note.status === 'ready') lines.push(decision.note.redacted ? 'Note redacted.' : `Note: ${decision.note.body}`);
    else lines.push('Note could not be loaded.');
  }
  return lines;
}

function resultLines(evaluation: EvaluationSummaryDto, result: EvaluationSummaryDto['results'][number], input: HandoverInput): string[] {
  const { words } = input;
  const drug = drugPresentation({ name: result.drug }).displayName;
  const phenotypes = result.genes
    .map((gene) => {
      const state = evaluation.geneStates.find((entry) => entry.gene === gene);
      return state?.phenotype ? `${gene}: ${state.phenotype}` : gene;
    })
    .join(' · ');
  const lines = [`- ${drug} — ${outcomeLabel(result.outcome)}${phenotypes ? ` · ${phenotypes}` : ''}`];
  // The first line of the stored recommendation plus strength, the same line the closed result row shows. Only a
  // shown outcome carries one: held, abstained and no-guideline results show their fixed words and no recommendation.
  const recommendationLine = result.outcome === 'shown' ? result.recommendationText?.split('\n').find((line) => line.trim() !== '') : undefined;
  if (recommendationLine) lines.push(`  ${recommendationLine}${result.strength ? ` · ${result.strength}` : ''}`);
  if (isNoGuidanceOutcome(result.outcome)) lines.push(`  ${NO_GUIDANCE_MARKER}`);
  const reason = reasonMessage(result);
  if (reason) lines.push(`  ${reason}`);
  const citation = formatCitationBrief(result.citation);
  if (citation) lines.push(`  ${words.source(citation)}`);
  lines.push(`  ${words.provenance(evaluation.knowledgeSetId, evaluation.engineVersion, evaluation.reportId)}`);
  for (const line of decisionLines(input.decisions.get(result.id), input.actor, words)) lines.push(`  ${line}`);
  // The verified PGx basis the decision form inserts; its own footer is stripped so the document carries it once, at the end.
  const basis = formatStoredResultBasis(evaluation, result);
  lines.push(`  ${basis.endsWith(` ${words.footer}`) ? basis.slice(0, -(words.footer.length + 1)) : basis}`);
  return lines;
}

function followupLine(entry: FollowupDto, input: HandoverInput): string {
  const { words } = input;
  const drug = drugPresentation({ name: entry.medicationName }).displayName;
  const outcome = entry.assessment
    ? entry.assessment.response === 'not-assessed'
      ? words.assessedNotAssessed(entry.assessment.date)
      : words.assessed(entry.assessment.date, entry.assessment.response)
    : words.scheduledNoOutcome;
  const next = entry.next ? ` · ${words.nextFollowup(entry.next.date, entry.next.timezone, clinicianLabel(entry.next.assignee, input.actor))}` : '';
  return `- ${drug} — ${outcome}${next}`;
}

/**
 * Deterministic plain-text handover summary (workflow #13, full panel; decisions D-1/D-3/D-4/D-5/D-6 of 2026-12-13).
 * Assembled only from stored fields and the product's fixed words: current results with their current decision (or
 * "No decision recorded") and verified PGx basis, then one line per follow-up thread with its latest outcome (or
 * "scheduled, no outcome documented"). Nothing is paraphrased, summarised or inferred; earlier evaluations, held
 * guidance and the what-if sandbox are excluded and the document says so. A truncated first page says so too.
 */
export function formatHandoverSummary(input: HandoverInput): string {
  const { words } = input;
  const generated = input.generatedAt.toLocaleString();
  const lines: string[] = [words.title(input.label), words.banner, words.generated(generated, clinicianLabel(input.actor)), '', words.resultsHeading];
  const current = input.evaluations.filter((evaluation) => !evaluationStanding(evaluation).fold);
  const results = current.flatMap((evaluation) => evaluation.results.map((result) => ({ evaluation, result })));
  if (results.length === 0) lines.push(words.noResults);
  for (const { evaluation, result } of results) lines.push(...resultLines(evaluation, result, input));
  if (input.moreResults) lines.push(words.moreResults);
  lines.push('', words.followupsHeading);
  // One line per thread, its latest entry only, in the order the follow-ups list shows them.
  const threads = new Map<string, FollowupDto>();
  for (const entry of input.followups) {
    const known = threads.get(entry.threadId);
    if (!known || entry.version > known.version) threads.set(entry.threadId, entry);
  }
  if (threads.size === 0) lines.push(words.noFollowups);
  for (const entry of threads.values()) lines.push(followupLine(entry, input));
  if (input.moreFollowups) lines.push(words.moreFollowups);
  lines.push('', words.exclusions, words.footer, words.generatedAt(generated));
  return lines.join('\n');
}
