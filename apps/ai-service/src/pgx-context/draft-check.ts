import type { z } from 'zod';
import { runSensors } from '../evaluators/sensors';
import { explainableResultSchema, explanationSchema, SENSORS } from '../evaluators/types';
import { PGX_CONTEXT_SENSORS, type AiPgxContext, type PgxContextSensorId } from './schema';
import { verifyAgainstPgxContext } from './sensors';

/** The labelled statements of a draft: exact quotes of the result, restatements of its fields, and plain-language glosses (spec 003 FR-003). */
export const draftStatementsSchema = explanationSchema;
export type DraftStatements = z.infer<typeof draftStatementsSchema>;

/** The one shown engine result a draft is about. A result that does not fit this shape is held, never checked in part. */
export const draftResultSchema = explainableResultSchema;
export type DraftResult = z.infer<typeof draftResultSchema>;

/** Both sets: P1-P5 against the patient's context (spec 059), S1-S6 against the one result (spec 003). */
export const DRAFT_SENSORS = [...PGX_CONTEXT_SENSORS, ...SENSORS] as const;
export type DraftSensorId = PgxContextSensorId | (typeof SENSORS)[number];

export interface DraftHold {
  sensor: DraftSensorId;
  code: string;
  message: string;
}

/** The text a reader sees: the statements in order, one space apart. */
export const draftTextOf = (draft: DraftStatements): string => draft.statements.map((s) => s.text).join(' ');

/**
 * Runs both sets of sensors over a labelled draft. P1-P5 alone cannot see a wrong drug name, a wrong phenotype, a reversed direction, an invented
 * dose or a reassurance, so neither set is enough by itself. An empty array means that every check passed; it never means the draft is approved.
 */
export function verifyDraftStatements(draft: DraftStatements, result: DraftResult, context: AiPgxContext): DraftHold[] {
  const statementHolds = runSensors(draft, result).map((hold): DraftHold => {
    const where = hold.statement === null ? 'The draft as a whole' : `Statement ${hold.statement + 1}`;
    return { sensor: hold.sensor, code: hold.reason, message: `${where} does not match the stored result.` };
  });
  return [...verifyAgainstPgxContext(draftTextOf(draft), context), ...statementHolds];
}
