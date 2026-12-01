/**
 * The help lane's public surface (spec 053 slice C3a): what the backend may use, and nothing else. The package entry re-exports exactly this.
 * The checks, the prompt, the lexicons and the test clients stay inside the lane; a test lists the entry's exports, so adding one is a
 * reviewed change.
 */
export { runHelpAnswer } from './answer';
export type { HelpLaneOptions, HelpQuestion } from './answer';
export { HELP_LABEL, HELP_LIMITS, HELP_REASONS, HELP_TASK } from './contracts';
export type { HelpLaneOutcome, HelpLink, HelpReason, HelpReceipt } from './contracts';
export type { ModelIdentity, ModelPort, ModelReply, ModelRequest } from '../model-clients/port';
