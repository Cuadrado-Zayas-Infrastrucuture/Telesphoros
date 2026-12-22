import { aiPgxContextSchema, DRAFT_SENSORS, draftStatementsSchema, zoneKGroundingChunkSchema } from '@telesphoros/ai-service';
import { CLINICAL_USE } from '@telesphoros/shared-types';
import { z } from 'zod';

const rxcuiDigitsSchema = z
  .string()
  .regex(/^[1-9][0-9]*$/, 'Choose a coded drug.')
  .max(16);

export const pgxAiContextQuerySchema = z.strictObject({
  rxcui: rxcuiDigitsSchema.optional(),
});
export type PgxAiContextQuery = z.infer<typeof pgxAiContextQuerySchema>;

export const verifyPgxDraftBodySchema = z.strictObject({
  draftText: z
    .string()
    .min(1, 'Draft text is required.')
    .max(20000, 'Draft text exceeds the 20,000-character limit.')
    .refine((value) => value.trim().length > 0, 'Draft text cannot be blank.'),
  /** The same text as labelled statements. Without them S1-S6 cannot run, so the draft cannot pass. */
  statements: draftStatementsSchema.shape.statements.optional(),
  rxcui: rxcuiDigitsSchema.optional(),
});
export type VerifyPgxDraftBody = z.infer<typeof verifyPgxDraftBodySchema>;

export const zoneKGroundingQuerySchema = z.strictObject({
  gene: z
    .string()
    .regex(/^[A-Z][A-Za-z0-9-]{1,19}$/)
    .optional(),
  drug: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => value.trim().length > 0)
    .optional(),
  rxcui: z
    .string()
    .regex(/^(?:rxcui:)?[1-9][0-9]{0,15}$/)
    .optional(),
  textQuery: z
    .string()
    .min(1)
    .max(200)
    .refine((value) => value.trim().length > 0)
    .optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});
export type ZoneKGroundingQueryParams = z.infer<typeof zoneKGroundingQuerySchema>;

export const pgxContextHoldSchema = z.strictObject({
  sensor: z.enum(DRAFT_SENSORS),
  code: z.string().min(1).max(120),
  message: z.string().min(1).max(500),
});

export const pgxAiContextResponseSchema = z.strictObject({
  patientId: z.uuid(),
  clinicalUse: z.literal(CLINICAL_USE),
  status: z.enum(['ready', 'held']),
  holdReasons: z.array(z.string().min(1).max(200)),
  context: aiPgxContextSchema.nullable(),
  groundingChunkCount: z.number().int().min(0),
});
export type PgxAiContextResponse = z.infer<typeof pgxAiContextResponseSchema>;

export const verifyPgxDraftResponseSchema = z.strictObject({
  patientId: z.uuid(),
  clinicalUse: z.literal(CLINICAL_USE),
  contextStatus: z.enum(['ready', 'held']),
  contextDigest: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  passed: z.boolean(),
  sensorsEvaluated: z.array(z.enum(DRAFT_SENSORS)),
  holds: z.array(pgxContextHoldSchema),
  holdReasons: z.array(z.string().min(1).max(200)),
});
export type VerifyPgxDraftResponse = z.infer<typeof verifyPgxDraftResponseSchema>;

export const zoneKGroundingResponseSchema = z.strictObject({
  clinicalUse: z.literal(CLINICAL_USE),
  knowledgeSetId: z.string().min(1).max(120).nullable(),
  totalIndexedChunks: z.number().int().min(0),
  hits: z.array(
    z.strictObject({
      chunk: zoneKGroundingChunkSchema,
      score: z.number().min(0),
    }),
  ),
});
export type ZoneKGroundingResponse = z.infer<typeof zoneKGroundingResponseSchema>;
