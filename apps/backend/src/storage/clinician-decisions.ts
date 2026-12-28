import type { CdrEntryKind, CdrResponse } from '@telesphoros/shared-types';

/** Clinician result decisions (spec 006 D01b): what the ledger repository takes and the refusals it can raise. Nothing was written when one is raised. */

export interface ClinicianDecisionInput {
  resultId: string;
  evaluationId: string;
  patientId: string;
  entryKind: CdrEntryKind;
  previousEntryId: string | null;
  response: CdrResponse | null;
  detailCodes: string[];
  reviewBy: string | null;
  note?: string;
  /** Normalised to UTC; absent means "now" (the database sets it to the recorded time). */
  occurredAt?: string;
  request: { id: string; hash: string };
}

export type CdrBasis = 'active' | 'retracted' | 'superseded' | 'quarantined' | 'disputed' | 'not-current';

export interface ResultBasis {
  resultId: string;
  evaluationId: string;
  patientId: string;
  basis: CdrBasis[];
  /** The basis rule (`cdr-eligibility-v1`) allows a decision or an amendment: the basis is `active` and the result is `shown`. */
  eligible: boolean;
  /** The author may withdraw an entry (`entered-in-error`): the basis is `active` and the result is not held. An entry on a result that is not `shown` can still be undone. */
  withdrawable: boolean;
}

/** The knowledge sets loaded now, one for each kind of evaluation; null when that kind is switched off. */
export interface LoadedKnowledgeSetIds {
  labKnowledgeSetId: string | null;
  syntheticKnowledgeSetId: string | null;
}

/** One result with a published recommendation and no standing decision, that a decision can be recorded on now. */
export interface UndecidedResult {
  resultId: string;
  evaluationId: string;
  drug: string;
  /** Whether the guidelines it was made with are still the loaded ones; `unknown` when that kind of evaluation is switched off. */
  knowledgeStatus: 'same' | 'changed' | 'unknown';
}

export interface UndecidedPatient {
  patientId: string;
  label: string;
  resultCount: number;
  /** The first few in stored order, never by strength. */
  results: UndecidedResult[];
}

export interface UndecidedResultsPage {
  items: UndecidedPatient[];
  /** Patients, results, and results left out because the cell they cite is under dispute: all from the page's own statement. */
  total: number;
  resultTotal: number;
  disputedTotal: number;
}

export class ClinicianDecisionNotFoundError extends Error {}
export class ClinicianDecisionRequestReusedError extends Error {}
export class ClinicianDecisionBindingError extends Error {}
export class ClinicianDecisionStaleError extends Error {}
export class ClinicianDecisionNotAuthorError extends Error {}
export class ClinicianDecisionNotClinicianError extends Error {}
export class ClinicianDecisionBasisError extends Error {}
export class ClinicianDecisionRuleError extends Error {
  constructor(readonly field: string) {
    super('A clinician decision rule was broken.');
  }
}
