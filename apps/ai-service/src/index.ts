export { parseRequest, requestSchema, contextSchema, profileSchema, candidateSchema, verdictSchema, outcomeSchema } from './contracts';
export type { Context, Profile, Ports, Outcome, Candidate, Verdict, Run, State, Observation } from './contracts';
export { syntheticProfile, liveReadiness } from './policy';
export { runSynthetic } from './kernel';
// The help lane (spec 053 slice C3a): the only part of the model harness the backend may load. Its surface is src/help/index.ts.
export { runHelpAnswer, HELP_LABEL, HELP_LIMITS, HELP_REASONS, HELP_TASK } from './help';
export type { HelpLaneOptions, HelpQuestion, HelpLaneOutcome, HelpLink, HelpReason, HelpReceipt, ModelIdentity, ModelPort, ModelReply, ModelRequest } from './help';
// The first model adapter (spec 053 slice C4a): Amazon Bedrock behind the same port, dormant. Only the backend builds it, and only when its switch is on.
export { bedrockRoute, createBedrockPort } from './adapters';
export type { BedrockConfig, BedrockRefusal, BedrockRoute, ProfileAllowlistEntry } from './adapters';
// Deterministic AI PGx context projector, P1-P5 context verifier sensors, and Zone K grounding helper (spec 059).
export {
  AI_PGX_CONTEXT_VERSION,
  AI_PGX_JSONLD_CONTEXT,
  PGX_CONTEXT_SENSORS,
  aiPgxContextInputSchema,
  aiPgxContextSchema,
  projectAiPgxContext,
  queryZoneKGrounding,
  verifyAgainstPgxContext,
  zoneKGroundingChunkSchema,
} from './pgx-context';
export type {
  ActiveMedicationContext,
  AiPgxContext,
  AiPgxContextInput,
  DrugAssessmentContext,
  GeneFindingContext,
  PgxContextHold,
  PgxContextSensorId,
  PhenoconversionNoticeContext,
  ZoneKGroundingChunk,
  ZoneKGroundingHit,
  ZoneKGroundingQuery,
} from './pgx-context';
