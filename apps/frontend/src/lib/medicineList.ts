import type { Outcome } from '@telesphoros/cpic-schema/vocabulary';
import type { GenomicCheck } from '@telesphoros/shared-types';
import { LIST_WORDS } from './genomicProfileWords';
import { checkOutcome, outcomeLabel } from './resultStatus';

/** One medication on the list. `key` tells two entries of one drug apart and does not change when the list is read again. */
export interface Medicine {
  key: string;
  name: string;
  check: GenomicCheck;
}

/**
 * The list's groups, in order (specs/066 5.2). The server's one word for "no recommendation" also covers a result that could not be evaluated, and
 * saying the guideline gives no recommendation would be wrong for that one, so it has its own group, in the words its stored result already has.
 */
export const LIST_OUTCOMES = ['shown', 'held', 'no-published-recommendation', 'abstained', 'no-guideline'] as const satisfies readonly Outcome[];

export function medicinesOf(checks: readonly GenomicCheck[]): Medicine[] {
  const seen = new Map<string, number>();
  return checks.map((check) => {
    const count = (seen.get(check.rxcui) ?? 0) + 1;
    seen.set(check.rxcui, count);
    return { key: `${check.rxcui}-${count}`, name: check.name ?? check.rxcui, check };
  });
}

/** The groups that have a medicine, each in the server's order: nothing is ranked. */
export function groupMedicines(medicines: readonly Medicine[]): { outcome: (typeof LIST_OUTCOMES)[number]; medicines: Medicine[] }[] {
  return LIST_OUTCOMES.map((outcome) => ({ outcome, medicines: medicines.filter((medicine) => checkOutcome(medicine.check) === outcome) })).filter(
    (group) => group.medicines.length > 0,
  );
}

export function groupHeading(outcome: string, count: number): string {
  return outcome === 'no-guideline' ? LIST_WORDS.noGuidelineGroup(count) : outcomeLabel(outcome);
}

/** What the list says about a medicine before it is opened (CW-4). `decided` holds the results a decision is known to be recorded on. */
export function medicineLines(check: GenomicCheck, decided: ReadonlySet<string>): string[] {
  const shown = check.results.filter((result) => result.outcome === 'shown');
  const notices = (check.contextNotices?.length ?? 0) + (check.candidateNotices?.length ?? 0);
  return [
    ...(checkOutcome(check) !== 'held' && check.results.some((result) => result.outcome === 'held') ? [LIST_WORDS.alsoHeld] : []),
    ...(notices > 0 ? [LIST_WORDS.canChange] : []),
    ...(check.conflict ? [LIST_WORDS.disagree] : []),
    ...(check.knowledgeChanged ? [LIST_WORDS.changed] : []),
    ...(shown.length > 0 && shown.every((result) => decided.has(result.resultId)) ? [LIST_WORDS.decided] : []),
  ];
}

/** The left edge of a medicine's card, by its word. Every word has one, at the same size: none is quieter than the others (C2). */
export function checkAccent(check: Pick<GenomicCheck, 'word'>): string {
  return `border-l-4 ${check.word === 'review' ? 'border-l-primary' : check.word === 'held' ? 'border-l-warning' : 'border-l-border'}`;
}
