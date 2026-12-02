import { z } from 'zod';
import { EXPLAIN_TASK, FAILURE_REASONS } from './explain-contracts';
import { KEYED_DIGEST } from './keyed-digest';

export const OUTCOME_V2 = 'agentic.explain-outcome.v2' as const;
const plainDigest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const keyedDigestSchema = z.string().regex(KEYED_DIGEST);
const code = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{1,63}$/);
const ref = z.string().regex(/^[A-Za-z0-9._:@-]{1,128}$/);
/**
 * Undated model ids that their provider documents as fixed, with no alias behind them (spec 053 C4a2-D1). Each is added by name in a reviewed
 * commit; no pattern admits an undated id that is not listed here.
 */
export const FIXED_UNDATED_MODEL_IDS = ['anthropic.claude-haiku-5-5'] as const;
/** A listed id as a literal inside the pattern: every character a regular expression treats specially is escaped, backslash included. */
const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
const fixedUndated = FIXED_UNDATED_MODEL_IDS.map(literal).join('|');
/**
 * An exact model version, never an alias or `latest` (FR-010): a dated, versioned id, or a listed fixed undated id, either one optionally behind
 * a geography prefix. `scripted-vN` is the offline stand-in.
 */
export const PINNED_MODEL_ID = new RegExp(`^(scripted-v\\d+|[a-z0-9.-]+\\.[a-z0-9-]+-\\d{8}-v\\d+:\\d+|(?:[a-z]+\\.)?(?:${fixedUndated}))$`);

export const modelIdentitySchema = z.strictObject({
  modelId: z.string().regex(PINNED_MODEL_ID),
  invocationPath: z.enum(['on-demand', 'inference-profile', 'scripted']),
  sdkVersion: z.string().regex(/^(none|\d+\.\d+\.\d+)$/),
});
export type ModelIdentity = z.infer<typeof modelIdentitySchema>;

/**
 * The durable record of one run (FR-009, FR-014): digests, fixed codes and real counters, and no text of any kind. Every string is a digest, a code,
 * an id or an enum, so there is nowhere for a result, a phenotype or a model word to go (R5). The evidence and output digests are keyed.
 */
export const outcomeV2Schema = z
  .strictObject({
    schemaVersion: z.literal(OUTCOME_V2),
    evidenceKind: z.literal('harness-run'),
    runId: ref,
    tenantId: ref,
    requesterRef: ref,
    task: z.literal(EXPLAIN_TASK),
    terminalState: z.enum(['released', 'held', 'expired']),
    reasonCode: z.enum([...FAILURE_REASONS, 'RELEASED']),
    detailCodes: z.array(code).max(16),
    harnessVersion: plainDigest,
    model: modelIdentitySchema.nullable(),
    digests: z.strictObject({ template: plainDigest.nullable(), evidence: keyedDigestSchema, output: keyedDigestSchema.nullable() }),
    guardsRun: z.array(z.enum(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'VERIFIER'])).max(7),
    counters: z.strictObject({
      slots: z.number().int().min(0).max(4),
      modelCalls: z.number().int().min(0).max(4),
      inputUnits: z.number().int().nonnegative().safe(),
      generatedUnits: z.number().int().nonnegative().safe(),
      usageState: z.enum(['known', 'unknown']),
    }),
  })
  .refine((o) => (o.terminalState === 'released') === (o.reasonCode === 'RELEASED'), { message: 'a release has the RELEASED reason and nothing else does' })
  .refine((o) => o.terminalState !== 'released' || (o.digests.output !== null && o.counters.usageState === 'known' && o.model !== null), {
    message: 'a release has an output digest, a pinned model and known usage',
  })
  .refine((o) => o.counters.modelCalls > 0 === (o.model !== null), { message: 'a model identity is recorded exactly when a model was called' });
export type OutcomeV2 = z.infer<typeof outcomeV2Schema>;
