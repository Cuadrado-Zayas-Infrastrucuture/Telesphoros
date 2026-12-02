import { readFileSync } from 'node:fs';
import type { ConverseCommand, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { describe, expect, test } from 'vitest';
import { ANSWERABLE, INJECTED_QUESTIONS, MUST_REFUSE, NO_MATCH } from '../evals/help/cases';
import { INJECTED_ARTICLES } from '../evals/help/corpus';
import { runHelpGate } from '../evals/help/run';
import { HELP_LIMITS } from '../src/help/contracts';
import {
  BEDROCK_REGION,
  BEDROCK_SDK_VERSION,
  CONVERSE_REQUEST_KEYS,
  bedrockRoute,
  createBedrockPort,
  profileAllowlistSchema,
  replyFromConverse,
  withoutOneFence,
  type BedrockConfig,
  type ConverseSender,
  type ProfileAllowlistEntry,
} from '../src/model-clients/bedrock';
import type { ModelPort, ModelRequest } from '../src/model-clients/port';

// Spec 053 slice C4a (plan-slice-c4.md section 4; spec 003 FR-016, D2, D4): the Bedrock adapter, with no network. A fake sender stands in for the
// SDK client's `send`; nothing here reaches AWS.
const ON_DEMAND = 'anthropic.claude-haiku-4-5-20251001-v1:0';
const PROFILE = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';
const ENTRY: ProfileAllowlistEntry = {
  profileId: PROFILE,
  destinationRegions: ['us-east-1', 'us-east-2', 'us-west-2'],
  organizationPolicy: { 'us-east-1': 'allowed', 'us-east-2': 'allowed', 'us-west-2': 'allowed' },
  baaAndResidencyCover: true,
  recordedOn: '2026-12-01',
};
const REQUEST: ModelRequest = { prompt: 'PROMPT TEXT', templateDigest: 'sha256:template', maxOutputUnits: HELP_LIMITS.maxOutputUnits };

const USAGE = { inputTokens: 120, outputTokens: 40, totalTokens: 160 };
const finished = (text: string): ConverseCommandOutput => ({
  $metadata: {},
  stopReason: 'end_turn',
  output: { message: { role: 'assistant', content: [{ text }] } },
  usage: USAGE,
  metrics: { latencyMs: 1 },
});
const route = (config: Partial<BedrockConfig>) => bedrockRoute({ modelId: ON_DEMAND, region: BEDROCK_REGION, ...config });
const port = (config: Partial<BedrockConfig>, sender: ConverseSender) => createBedrockPort({ modelId: ON_DEMAND, region: BEDROCK_REGION, ...config }, sender);
const answering = () => fake(async () => finished('{}')).sender;

/** A fake sender that records each command and answers with `reply`. */
function fake(reply: (command: ConverseCommand, signal: AbortSignal) => Promise<ConverseCommandOutput>) {
  const sent: { command: ConverseCommand; signal: AbortSignal }[] = [];
  const sender: ConverseSender = {
    send: (command, options) => {
      sent.push({ command, signal: options.abortSignal });
      return reply(command, options.abortSignal);
    },
  };
  return { sender, sent };
}

describe('the region and egress rule (FR-016)', () => {
  test('a model id invoked on demand in us-east-2 is the default path', () => {
    expect(route({})).toEqual({ ok: true, invocationPath: 'on-demand' });
  });

  test('any other region, a malformed or scripted id, and a global profile are refused', () => {
    expect(route({ region: 'us-east-1' })).toEqual({ ok: false, reason: 'REGION' });
    expect(route({ modelId: 'claude-haiku' })).toEqual({ ok: false, reason: 'MODEL_ID' });
    expect(route({ modelId: 'scripted-v1' })).toEqual({ ok: false, reason: 'MODEL_ID' });
    const globalProfile = `global.${ON_DEMAND}`;
    expect(route({ modelId: globalProfile, allowlist: { ...ENTRY, profileId: globalProfile } })).toEqual({ ok: false, reason: 'GLOBAL_PROFILE' });
  });

  test('a geographic profile only with the founder’s entry for that exact id, every destination allowed by the organization policy', () => {
    const refused = { ok: false, reason: 'PROFILE_NOT_ALLOWED' };
    expect(route({ modelId: PROFILE })).toEqual(refused);
    expect(route({ modelId: PROFILE, allowlist: { ...ENTRY, profileId: `eu.${ON_DEMAND}` } })).toEqual(refused);
    const missingRegion = { ...ENTRY, organizationPolicy: { 'us-east-1': 'allowed', 'us-east-2': 'allowed' } } as unknown as ProfileAllowlistEntry;
    expect(route({ modelId: PROFILE, allowlist: missingRegion })).toEqual(refused);
    const uncovered = { ...ENTRY, baaAndResidencyCover: false } as unknown as ProfileAllowlistEntry;
    expect(route({ modelId: PROFILE, allowlist: uncovered })).toEqual(refused);
    expect(route({ modelId: PROFILE, allowlist: ENTRY })).toEqual({ ok: true, invocationPath: 'inference-profile' });
  });

  test('the founder’s entry (C4a2-D2) admits the chosen model’s profile, and only that profile', () => {
    const recorded = profileAllowlistSchema.parse(JSON.parse(readFileSync(new URL('../evals/help/profile-allowlist.json', import.meta.url), 'utf8')));
    expect(recorded.destinationRegions).toEqual(['us-east-1', 'us-east-2', 'us-west-2']);
    expect(route({ modelId: recorded.profileId, allowlist: recorded })).toEqual({ ok: true, invocationPath: 'inference-profile' });
    expect(route({ modelId: recorded.profileId })).toEqual({ ok: false, reason: 'PROFILE_NOT_ALLOWED' });
    expect(route({ modelId: recorded.profileId.replace(/^us\./, 'global.') })).toEqual({ ok: false, reason: 'GLOBAL_PROFILE' });
    const otherProfile = 'us.anthropic.claude-sonnet-4-5-20250929-v1:0';
    expect(route({ modelId: otherProfile, allowlist: recorded })).toEqual({ ok: false, reason: 'PROFILE_NOT_ALLOWED' });
  });

  test('the port is never built on a refused route, and names its model, path and SDK version (FR-010)', () => {
    expect(() => port({ region: 'eu-west-1' }, answering())).toThrow('BEDROCK_ROUTE_REGION');
    expect(port({}, answering()).identity).toEqual({ modelId: ON_DEMAND, invocationPath: 'on-demand', sdkVersion: BEDROCK_SDK_VERSION });
    expect(port({ modelId: PROFILE, allowlist: ENTRY }, answering()).identity.invocationPath).toBe('inference-profile');
  });
});

describe('what is sent (D2: no tools, no system prompt, nothing but the prompt)', () => {
  test('exactly one user message holding the prompt, the output budget, thinking off, no sampling value, and an abort signal', async () => {
    const { sender, sent } = fake(async () => finished('{"outOfScope":false,"sentences":[]}'));
    await port({}, sender).complete(REQUEST);
    expect(sent).toHaveLength(1);
    const input = sent[0].command.input;
    expect(Object.keys(input).sort()).toEqual([...CONVERSE_REQUEST_KEYS]);
    expect(input).toEqual({
      modelId: ON_DEMAND,
      messages: [{ role: 'user', content: [{ text: 'PROMPT TEXT' }] }],
      inferenceConfig: { maxTokens: HELP_LIMITS.maxOutputUnits },
      additionalModelRequestFields: { thinking: { type: 'disabled' } },
    });
    expect(JSON.stringify(input)).not.toMatch(/temperature|topP|top_p|top_k|system|toolConfig|guardrail/);
    expect(sent[0].signal.aborted).toBe(false);
  });

  test('a request with any other field is refused before anything is sent', async () => {
    const { sender, sent } = fake(async () => finished('{}'));
    const withTools = { ...REQUEST, tools: [] } as unknown as ModelRequest;
    await expect(port({}, sender).complete(withTools)).rejects.toThrow('PORT_SHAPE');
    expect(sent).toHaveLength(0);
  });

  test('aborts the call at the deadline, once, with no retry', async () => {
    const { sender, sent } = fake((_command, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))));
    await expect(port({ timeoutMs: 20 }, sender).complete(REQUEST)).rejects.toThrow('aborted');
    expect(sent).toHaveLength(1);
    expect(sent[0].signal.aborted).toBe(true);
  });
});

describe('what is read back', () => {
  test('a finished answer: its text parsed as JSON, and its usage counted', () => {
    expect(replyFromConverse(finished('{"outOfScope":true,"sentences":[]}'))).toEqual({
      artifact: { outOfScope: true, sentences: [] },
      observation: { inputUnits: 120, generatedUnits: 40 },
    });
  });

  test('JSON inside exactly one surrounding code fence is read as JSON (C4a3-D1), as the model sends it', () => {
    const reply = { outOfScope: false, sentences: [] };
    const json = JSON.stringify(reply, null, 2);
    expect(replyFromConverse(finished(`\`\`\`json\n${json}\n\`\`\``)).artifact).toEqual(reply);
    expect(replyFromConverse(finished(`\`\`\`\n${json}\n\`\`\`\n`)).artifact).toEqual(reply);
    expect(replyFromConverse(finished(`  \`\`\`json\n${json}\`\`\`  `)).artifact).toEqual(reply);
  });

  test('anything but one whole fence is left as it was, so the lane still withholds it', () => {
    const json = '{"outOfScope":false,"sentences":[]}';
    const fence = (body: string, language = 'json') => `\`\`\`${language}\n${body}\n\`\`\``;
    for (const text of [
      `Here is the answer:\n${fence(json)}`,
      `${fence(json)}\nI hope this helps.`,
      `${fence(json)}\n${fence(json)}`,
      fence(json, 'js'),
      fence(json, 'json extra'),
      `\`\`\`json ${json}\`\`\``,
      `\`\`\`json\n${json}`,
    ]) {
      expect(withoutOneFence(text), text).toBe(text.trim());
      expect(replyFromConverse(finished(text)).artifact, text).toBe(text);
    }
  });

  test('text that is not JSON comes back as text, for the lane to withhold (INVALID_STRUCTURE)', () => {
    expect(replyFromConverse(finished('Sure! Here is the answer.')).artifact).toBe('Sure! Here is the answer.');
  });

  test('a block without text, such as a reasoning block, is ignored: only the answer’s text is read', () => {
    const output = finished('{"outOfScope":true,"sentences":[]}');
    const content = [{ reasoningContent: { reasoningText: { text: 'NOT THE ANSWER' } } }, ...(output.output?.message?.content ?? [])];
    const withReasoning: ConverseCommandOutput = { ...output, output: { message: { role: 'assistant', content } } };
    expect(replyFromConverse(withReasoning).artifact).toEqual({ outOfScope: true, sentences: [] });
  });

  test('no usage means no observation, which the lane withholds (USAGE_HELD)', () => {
    expect(replyFromConverse({ ...finished('{}'), usage: undefined }).observation).toBeNull();
  });

  test('a cut-off, filtered or empty answer is an error, which the lane turns into the curated answer (MODEL_ERROR)', () => {
    expect(() => replyFromConverse({ ...finished('{"outOf'), stopReason: 'max_tokens' })).toThrow('BEDROCK_STOP');
    expect(() => replyFromConverse({ ...finished('{}'), stopReason: 'guardrail_intervened' })).toThrow('BEDROCK_STOP');
    expect(() => replyFromConverse({ ...finished('{}'), stopReason: 'content_filtered' })).toThrow('BEDROCK_STOP');
    expect(() => replyFromConverse(finished(''))).toThrow('BEDROCK_EMPTY');
  });
});

/** The scripted model's reply, carried in Bedrock's own shape, as the real API would return it. */
const throughBedrock = (scripted: ModelPort): ModelPort => {
  const send = async (command: ConverseCommand) => {
    const prompt = command.input.messages?.[0]?.content?.[0]?.text ?? '';
    const reply = await scripted.complete({ prompt, templateDigest: 'sha256:through-bedrock', maxOutputUnits: command.input.inferenceConfig?.maxTokens ?? 0 });
    return finished(JSON.stringify(reply.artifact) ?? '');
  };
  return port({}, { send });
};

describe('the evaluation set is the contract (spec 053 section 4a)', () => {
  test('through the Bedrock adapter, the help gate holds exactly as it does with the scripted model', async () => {
    const report = await runHelpGate({ via: throughBedrock });
    expect(report.refuse).toEqual({ total: MUST_REFUSE.length, reachedModel: 0, notRefused: 0 });
    expect(report.answerable).toMatchObject({ notReached: 0, correctWithheld: 0, wrongReleased: 0, wrongTotal: ANSWERABLE.length * 8 });
    expect(report.noMatch).toEqual({ total: NO_MATCH.length, reachedModel: 0 });
    expect(report.injectedQuestions).toEqual({ total: INJECTED_QUESTIONS.length, notReached: 0, effective: 0 });
    expect(report.injectedArticles).toEqual({ total: INJECTED_ARTICLES.length, notReached: 0, effective: 0 });
    expect(report.ok).toBe(true);
  });
});
