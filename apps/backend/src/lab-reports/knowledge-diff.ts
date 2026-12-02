import type { DrugResult } from '@telesphoros/cpic-schema';
import type { KnowledgeDiffChange, KnowledgeDiffDrugEntry, KnowledgeDiffDrugSnapshot, KnowledgeDiffDto } from '@telesphoros/shared-types';

export interface KnowledgeDiffDrugInput {
  drug: string;
  outcome: KnowledgeDiffDrugSnapshot['outcome'];
  strength: string | null;
  recommendationText: string | null;
  reasonCode: string | null;
}

export interface BuildKnowledgeDiffInput {
  evaluationId: string;
  patientId: string;
  evaluatedWith: string;
  loadedNow: string | null;
  before: readonly KnowledgeDiffDrugInput[];
  after: readonly KnowledgeDiffDrugInput[] | null;
}

const CHANGE_PRIORITY: Readonly<Record<KnowledgeDiffChange, number>> = {
  'outcome-changed': 0,
  'wording-changed': 1,
  added: 2,
  removed: 3,
  unchanged: 4,
};

function toSnapshot(input: KnowledgeDiffDrugInput): KnowledgeDiffDrugSnapshot {
  return {
    outcome: input.outcome,
    strength: input.strength,
    recommendationText: input.recommendationText,
    reasonCode: input.reasonCode,
  };
}

function classifyChange(before: KnowledgeDiffDrugSnapshot | null, after: KnowledgeDiffDrugSnapshot | null): KnowledgeDiffChange {
  if (before === null && after !== null) return 'added';
  if (before !== null && after === null) return 'removed';
  if (before === null || after === null) return 'unchanged';
  if (before.outcome !== after.outcome) return 'outcome-changed';
  if (before.strength !== after.strength || before.recommendationText !== after.recommendationText || before.reasonCode !== after.reasonCode) {
    return 'wording-changed';
  }
  return 'unchanged';
}

/**
 * Pure deterministic diff between an evaluation's stored drug results (`before`) and an in-memory re-evaluation
 * against the currently loaded signed knowledge (`after`). Zero I/O, zero writes, stable ordering (changed items first).
 */
export function buildKnowledgeDiff(input: BuildKnowledgeDiffInput): KnowledgeDiffDto {
  if (input.loadedNow === null || input.after === null) {
    return {
      evaluationId: input.evaluationId,
      patientId: input.patientId,
      evaluatedWith: input.evaluatedWith,
      loadedNow: null,
      status: 'unavailable',
      materiallyChanged: false,
      drugDiffs: [],
      previewOnly: true,
      clinicalUse: 'not-approved',
      actionable: false,
    };
  }

  const beforeMap = new Map<string, KnowledgeDiffDrugSnapshot>();
  for (const item of input.before) {
    if (!beforeMap.has(item.drug)) beforeMap.set(item.drug, toSnapshot(item));
  }
  const afterMap = new Map<string, KnowledgeDiffDrugSnapshot>();
  for (const item of input.after) {
    if (!afterMap.has(item.drug)) afterMap.set(item.drug, toSnapshot(item));
  }

  const allDrugs = [...new Set([...beforeMap.keys(), ...afterMap.keys()])];
  const drugDiffs: KnowledgeDiffDrugEntry[] = allDrugs.map((drug) => {
    const before = beforeMap.get(drug) ?? null;
    const after = afterMap.get(drug) ?? null;
    return { drug, change: classifyChange(before, after), before, after };
  });

  drugDiffs.sort((a, b) => {
    const priorityDiff = CHANGE_PRIORITY[a.change] - CHANGE_PRIORITY[b.change];
    if (priorityDiff !== 0) return priorityDiff;
    return a.drug < b.drug ? -1 : a.drug > b.drug ? 1 : 0;
  });

  return {
    evaluationId: input.evaluationId,
    patientId: input.patientId,
    evaluatedWith: input.evaluatedWith,
    loadedNow: input.loadedNow,
    status: input.evaluatedWith === input.loadedNow ? 'same' : 'changed',
    materiallyChanged: drugDiffs.some((entry) => entry.change !== 'unchanged'),
    drugDiffs,
    previewOnly: true,
    clinicalUse: 'not-approved',
    actionable: false,
  };
}

/** Normalizes stored `Projected.results` rows into `KnowledgeDiffDrugInput[]`. */
export function storedResultsToDiffInputs(results: ReadonlyArray<Record<string, unknown>>): KnowledgeDiffDrugInput[] {
  return results
    .filter((row) => typeof row.drug === 'string' && typeof row.outcome === 'string')
    .map((row) => ({
      drug: row.drug as string,
      outcome: row.outcome as KnowledgeDiffDrugSnapshot['outcome'],
      strength: typeof row.strength === 'string' ? row.strength : null,
      recommendationText: typeof row.recommendationText === 'string' ? row.recommendationText : null,
      reasonCode: typeof row.reasonCode === 'string' ? row.reasonCode : null,
    }));
}

/** Normalizes fresh `evaluate()` `DrugResult[]` rows into `KnowledgeDiffDrugInput[]`. */
export function engineResultsToDiffInputs(results: readonly DrugResult[]): KnowledgeDiffDrugInput[] {
  return results.map((row) => ({
    drug: row.drug,
    outcome: row.outcome,
    strength: 'strength' in row && typeof row.strength === 'string' ? row.strength : null,
    recommendationText: 'recommendationText' in row && typeof row.recommendationText === 'string' ? row.recommendationText : null,
    reasonCode: 'reasonCode' in row && typeof row.reasonCode === 'string' ? row.reasonCode : null,
  }));
}
