import { loadEnv } from '../config/env';
import { helpModelPort, HelpModelSwitch } from './help.module';

// Spec 053 C4b (founder decision 2026-12-01): Help's model port exists only when HELP_MODEL is enabled AND the clinical hold is lifted. Building it
// makes no call: the SDK client connects on its first request.
const base = { NODE_ENV: 'development', JWT_SECRET: 'a-test-secret-that-is-comfortably-over-32-chars' };
const settings = {
  ...base,
  HELP_MODEL: 'enabled',
  HELP_MODEL_ID: 'anthropic.claude-haiku-4-5-20251001-v1:0',
  HELP_MODEL_REGION: 'us-east-2',
  HELP_MODEL_TENANT_DAILY_CAP: '50',
  HELP_MODEL_FLEET_MONTHLY_CAP: '1000',
};

describe("Help's model port (spec 053 C4b)", () => {
  it('is the Bedrock port, naming its pinned model, when the switch is on and the hold lifted', () => {
    const port = helpModelPort(loadEnv(settings), true);
    expect(port?.identity).toEqual({ modelId: settings.HELP_MODEL_ID, invocationPath: 'on-demand', sdkVersion: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
    expect(new HelpModelSwitch(loadEnv(settings), true).enabled).toBe(true);
  });

  it('is null, and the switch reads off, while the clinical hold is in place', () => {
    expect(helpModelPort(loadEnv(settings), false)).toBeNull();
    expect(new HelpModelSwitch(loadEnv(settings), false).enabled).toBe(false);
  });

  it('is null, and the switch reads off, while HELP_MODEL is disabled, hold lifted or not', () => {
    const off = loadEnv(base);
    expect(helpModelPort(off, true)).toBeNull();
    expect(new HelpModelSwitch(off, true).enabled).toBe(false);
  });
});
