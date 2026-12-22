import { drugPresentation, type EvaluationSummaryDto, type GenomicProfileDto } from '@telesphoros/shared-types';
import { LIST_OUTCOMES } from './medicineList';
import { knownOutcome } from './resultStatus';

/** One drug and outcome among the results that no listed medication accounts for. */
export interface OtherResult {
  key: string;
  name: string;
  outcome: (typeof LIST_OUTCOMES)[number];
  count: number;
  /** The newest of them: what the row links to. */
  resultId: string;
  knowledgeChanged: boolean;
}

/** A report held as a whole: it has no drug results, so nothing else on the tab would mention it. */
export interface HeldReport {
  evaluationId: string;
  createdAt: string;
  message: string | null;
}

/** The evaluations the genomic profile itself is built from: current, active, and confirmed by a second person as this patient's. */
const usable = (evaluation: EvaluationSummaryDto) => evaluation.current && evaluation.state === 'active' && evaluation.advisory.patientLink === 'verified';

/**
 * The patient's current results that the medicine list does not show. The profile matches a result to a medication by drug code only, so a drug that
 * is not recorded, or a result that carries no code, is on no row; without this a recommendation or a hold for it would be seen only in History.
 */
export function otherResults(evaluations: readonly EvaluationSummaryDto[], profile: Pick<GenomicProfileDto, 'medications'>): { results: OtherResult[]; heldReports: HeldReport[] } {
  const listed = new Set(profile.medications.flatMap((check) => check.results.map((result) => result.resultId)));
  const newestFirst = evaluations.filter(usable).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const rows = new Map<string, OtherResult>();
  for (const evaluation of newestFirst) {
    const knowledgeChanged = evaluation.advisory.knowledge?.status === 'changed';
    for (const result of evaluation.results) {
      if (listed.has(result.id)) continue;
      const name = drugPresentation({ name: result.drug }).displayName;
      const outcome = knownOutcome(result.outcome);
      const key = `${outcome}:${name.toLowerCase()}`;
      const row = rows.get(key);
      if (row) {
        row.count += 1;
        row.knowledgeChanged ||= knowledgeChanged;
      } else rows.set(key, { key, name, outcome, count: 1, resultId: result.id, knowledgeChanged });
    }
  }
  return {
    results: LIST_OUTCOMES.flatMap((outcome) => [...rows.values()].filter((row) => row.outcome === outcome)),
    heldReports: newestFirst
      .filter((evaluation) => evaluation.disposition === 'held' && evaluation.results.length === 0)
      .map(({ id, createdAt, hold }) => ({ evaluationId: id, createdAt, message: hold?.message ?? null })),
  };
}
