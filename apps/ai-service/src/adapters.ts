/**
 * The model adapters' public surface (spec 053 slice C4a): what the backend may build, and nothing else. The package entry re-exports exactly
 * this, so it never names the harness's own folders; a test holds this file to the Bedrock adapter's builder and route rule.
 */
export { bedrockRoute, createBedrockPort } from './model-clients/bedrock';
export type { BedrockConfig, BedrockRefusal, BedrockRoute, ProfileAllowlistEntry } from './model-clients/bedrock';
