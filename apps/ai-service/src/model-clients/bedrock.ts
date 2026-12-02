import { BedrockRuntimeClient, ConverseCommand, type ConverseCommandInput, type ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { z } from 'zod';
import { HELP_LIMITS } from '../help/contracts';
import { PINNED_MODEL_ID, type ModelIdentity } from '../outcome-v2';
import { assertRequestShape, type ModelPort, type ModelReply } from './port';

/**
 * Spec 053 slice C4a (plan-slice-c4.md section 4; spec 003 FR-016, D2, D4): the first real model adapter, Amazon Bedrock's Converse API, behind
 * the same port the scripted model uses. It is dormant: nothing in this package constructs it, and the backend does so only when its switch is
 * on (C4b). A request is exactly one user message holding the prompt and one fixed field that turns the model's thinking off, with no system
 * prompt, no tools and no other field; one attempt, no SDK retry, and an abort at the deadline. Anything but a finished text answer with its
 * usage is an error or a reply the lane withholds (spec 053 C4a2).
 */

/** The SDK version in package.json, exact (D4). A test holds the two equal; it is written into every receipt (FR-010). */
export const BEDROCK_SDK_VERSION = '3.1153.0';
/** The only region a call may be made in (FR-016). */
export const BEDROCK_REGION = 'us-east-2';
/**
 * The keys of a Converse request, and nothing else: no `system`, no `toolConfig`, no guardrail field can be sent (D2). The one model field is
 * the constant that turns thinking off (C4a2-D3); no sampling value is sent, because the chosen model accepts only its defaults.
 */
export const CONVERSE_REQUEST_KEYS = ['additionalModelRequestFields', 'inferenceConfig', 'messages', 'modelId'] as const;

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
interface RecordedPolicy {
  destinationRegions: string[];
  organizationPolicy: Record<string, 'allowed'>;
}
function everyDestinationAllowed(entry: RecordedPolicy): boolean {
  return entry.destinationRegions.every((region) => entry.organizationPolicy[region] === 'allowed');
}
/**
 * The founder's record for one geographic (cross-region) inference profile (FR-016): the exact profile id, every region it may send to, the
 * organization policy's answer for each of them, and that the BAA and the residency claim cover them. Without it a profile is refused.
 */
const allowlistShape = z.strictObject({
  profileId: z.string().regex(PINNED_MODEL_ID),
  destinationRegions: z.array(z.string().regex(REGION)).min(1),
  organizationPolicy: z.record(z.string().regex(REGION), z.literal('allowed')),
  baaAndResidencyCover: z.literal(true),
  recordedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export const profileAllowlistSchema = allowlistShape.refine(everyDestinationAllowed, { message: 'every destination must be allowed by the organization policy' });
export type ProfileAllowlistEntry = z.infer<typeof profileAllowlistSchema>;

export interface BedrockConfig {
  /** The pinned model id, or the id of an allow-listed geographic profile. */
  modelId: string;
  region: string;
  allowlist?: ProfileAllowlistEntry | null;
  /** The abort for the one call; the lane's own deadline is the same by default (HELP_LIMITS.deadlineMs). */
  timeoutMs?: number;
}

/** Why a route is refused. */
export type BedrockRefusal = 'REGION' | 'MODEL_ID' | 'GLOBAL_PROFILE' | 'PROFILE_NOT_ALLOWED';
export type BedrockRoute = { ok: true; invocationPath: 'on-demand' | 'inference-profile' } | { ok: false; reason: BedrockRefusal };

/**
 * The region and egress rule (FR-016), as a pure function: `us-east-2` only; a model id invoked on demand by default; a `global.*` profile always
 * refused; a geographic profile only with the founder's allowlist entry for that exact id.
 */
export function bedrockRoute(config: Pick<BedrockConfig, 'modelId' | 'region' | 'allowlist'>): BedrockRoute {
  if (config.region !== BEDROCK_REGION) return { ok: false, reason: 'REGION' };
  if (!PINNED_MODEL_ID.test(config.modelId) || config.modelId.startsWith('scripted')) return { ok: false, reason: 'MODEL_ID' };
  if (config.modelId.startsWith('global.')) return { ok: false, reason: 'GLOBAL_PROFILE' };
  // An on-demand id is `provider.model`; a profile puts a geography in front of it (`us.provider.model`).
  if (config.modelId.split('.').length < 3) return { ok: true, invocationPath: 'on-demand' };
  const entry = profileAllowlistSchema.safeParse(config.allowlist);
  if (!entry.success || entry.data.profileId !== config.modelId) return { ok: false, reason: 'PROFILE_NOT_ALLOWED' };
  return { ok: true, invocationPath: 'inference-profile' };
}

/** The one method of the SDK client the adapter uses, so a test can stand in for the network. */
export interface ConverseSender {
  send(command: ConverseCommand, options: { abortSignal: AbortSignal }): Promise<ConverseCommandOutput>;
}

/**
 * The reply, read strictly: the text of a finished answer, parsed as JSON when it is JSON, and the usage when Bedrock reports it. Any block
 * without text (a reasoning block, should one ever come) is ignored.
 */
export function replyFromConverse(output: ConverseCommandOutput): ModelReply {
  if (output.stopReason !== 'end_turn') throw new Error('BEDROCK_STOP');
  const blocks = output.output?.message?.content ?? [];
  const text = blocks.map((block) => block.text ?? '').join('');
  if (text.length === 0) throw new Error('BEDROCK_EMPTY');
  const artifact = parsedOrText(text);
  const inputUnits = output.usage?.inputTokens;
  const generatedUnits = output.usage?.outputTokens;
  // No usage, no answer: the lane withholds a reply whose cost it cannot count (USAGE_HELD).
  if (!Number.isInteger(inputUnits) || !Number.isInteger(generatedUnits)) return { artifact, observation: null };
  return { artifact, observation: { inputUnits: inputUnits as number, generatedUnits: generatedUnits as number } };
}

/**
 * JSON when the text is JSON, bare or inside exactly one surrounding Markdown code fence (spec 053 C4a3-D1: the model wraps its JSON in one);
 * otherwise the text itself, which the lane's schema refuses, so the curated answer shows (INVALID_STRUCTURE).
 */
function parsedOrText(text: string): unknown {
  try {
    return JSON.parse(withoutOneFence(text));
  } catch {
    return text;
  }
}

/**
 * The body of one fence that wraps the whole reply, opened by ```json or a bare ``` on its own line and closed by ``` at the very end, with no
 * other fence inside it and nothing outside it. Anything else comes back as it was, so text before or after a fence, or two fences, still fail.
 */
export function withoutOneFence(text: string): string {
  const reply = text.trim();
  const opener = reply.indexOf('\n');
  if (!reply.startsWith('```') || !reply.endsWith('```') || opener < 0) return reply;
  const language = reply.slice(3, opener).trim();
  if (language !== '' && language !== 'json') return reply;
  const body = reply.slice(opener + 1, -3);
  return body.includes('```') ? reply : body;
}

/** The real client: the region fixed, and one attempt, so the SDK never retries behind the lane's back (FR-H10). */
function sdkSender(): ConverseSender {
  const client = new BedrockRuntimeClient({ region: BEDROCK_REGION, maxAttempts: 1 });
  return { send: (command, options) => client.send(command, options) };
}

/** Builds the port, or throws if the route is refused. Only the backend calls this, and only with its switch on (C4b). */
export function createBedrockPort(config: BedrockConfig, sender?: ConverseSender): ModelPort {
  const route = bedrockRoute(config);
  if (!route.ok) throw new Error(`BEDROCK_ROUTE_${route.reason}`);
  const identity: ModelIdentity = { modelId: config.modelId, invocationPath: route.invocationPath, sdkVersion: BEDROCK_SDK_VERSION };
  const client = sender ?? sdkSender();
  const timeoutMs = config.timeoutMs ?? HELP_LIMITS.deadlineMs;
  return {
    identity,
    async complete(request) {
      assertRequestShape(request);
      const input: ConverseCommandInput = {
        modelId: config.modelId,
        messages: [{ role: 'user', content: [{ text: request.prompt }] }],
        inferenceConfig: { maxTokens: request.maxOutputUnits },
        additionalModelRequestFields: { thinking: { type: 'disabled' } },
      };
      if (Object.keys(input).sort().join() !== CONVERSE_REQUEST_KEYS.join()) throw new Error('CONVERSE_SHAPE');
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), timeoutMs);
      try {
        return replyFromConverse(await client.send(new ConverseCommand(input), { abortSignal: abort.signal }));
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
