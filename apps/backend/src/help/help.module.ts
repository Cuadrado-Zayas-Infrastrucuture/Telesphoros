import { Body, type CanActivate, Controller, HttpCode, Inject, Injectable, Logger, Module, Post, UseGuards } from '@nestjs/common';
import { createBedrockPort, HELP_LIMITS, runHelpAnswer, type HelpLaneOutcome, type ModelPort } from '@telesphoros/ai-service';
import { ROLES } from '@telesphoros/shared-types';
import { z } from 'zod';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ENV, helpModelAllowlist, type Env } from '../config/env';
import { Database } from '../db/database';
import { RateLimitClass } from '../rate-limit/rate-limit.decorators';
import { clinicalHoldLifted } from './clinical-hold';
import { HelpCaps, InMemoryHelpCaps, PostgresHelpCaps } from './help-caps';

/**
 * Spec 053 slice C3b: POST /help/answer, Help's model path on the server (specs/053-help-chat/plan-slice-c3.md section 4). It sends the question, the screen read
 * from the address, and the person's roles from their session to the help lane (apps/ai-service), and answers with the released model answer or exactly the
 * curated answer. Off everywhere by default: the Bedrock port is built only when HELP_MODEL=enabled and the founder's clinical hold is lifted (spec 053 C4b).
 */

/** The model the lane calls: the Bedrock port when the switch is on and the clinical hold lifted (spec 053 C4b), otherwise null. The route's tests supply a scripted one. */
export const HELP_MODEL_PORT = Symbol('HELP_MODEL_PORT');
/** Whether the founder's clinical hold is lifted (src/help/clinical-hold.ts, the switch's one reader), read once at start. */
export const CLINICAL_HOLD_LIFTED = Symbol('CLINICAL_HOLD_LIFTED');

/** HELP_MODEL and the clinical hold, read in one place. The route is open only when both allow it and a model is registered. */
@Injectable()
export class HelpModelSwitch {
  readonly enabled: boolean;
  constructor(@Inject(ENV) env: Env, @Inject(CLINICAL_HOLD_LIFTED) holdLifted: boolean) {
    this.enabled = env.HELP_MODEL === 'enabled' && holdLifted;
  }
}

/** Builds Help's model port when, and only when, HELP_MODEL is enabled and the clinical hold is lifted. Configuration has already checked the settings. */
export function helpModelPort(env: Env, holdLifted: boolean): ModelPort | null {
  if (env.HELP_MODEL !== 'enabled' || !holdLifted || !env.HELP_MODEL_ID || !env.HELP_MODEL_REGION) return null;
  const allowlist = helpModelAllowlist(env.HELP_MODEL_PROFILE_ALLOWLIST);
  return createBedrockPort({ modelId: env.HELP_MODEL_ID, region: env.HELP_MODEL_REGION, allowlist: allowlist === 'INVALID' ? null : allowlist });
}

const OFF_MESSAGE = "Help's model answers are switched off.";
const switchedOff = () => AppException.unavailable(OFF_MESSAGE, [{ field: 'request', message: OFF_MESSAGE, reason: 'HELP_MODEL_OFF' }]);

/**
 * The switch, as a guard: Nest runs the global guards first (sign-in, then role), so a caller who is not signed in or has no role learns nothing about it, and
 * the 503 comes before the body is read (decision C3-D2). The drawer answers from its curated articles whenever the route does not answer.
 */
@Injectable()
export class HelpModelGate implements CanActivate {
  constructor(
    private readonly help: HelpModelSwitch,
    @Inject(HELP_MODEL_PORT) private readonly port: ModelPort | null,
  ) {}
  canActivate(): boolean {
    if (!this.help.enabled || !this.port) throw switchedOff();
    return true;
  }
}

/** The question and the address in view. Nothing else: the roles come from the session, and no patient data is accepted. */
export const helpQuestionSchema = z
  .object({
    question: z.string().trim().min(1).max(HELP_LIMITS.maxQuestionChars),
    // An address in the app, as the browser shows it: a screen to read, never a link to follow.
    pathname: z
      .string()
      .max(200)
      .regex(/^\/[A-Za-z0-9/_-]*$/),
  })
  .strict();
export type HelpQuestionBody = z.infer<typeof helpQuestionSchema>;

/** What the drawer receives: the released answer, or exactly the curated one. Why a model answer was withheld is never sent (FR-H4). */
export type HelpAnswerDto = Extract<HelpLaneOutcome, { kind: 'model' }> | { kind: 'curated'; answer: Extract<HelpLaneOutcome, { kind: 'curated' }>['answer'] };

@Injectable()
export class HelpAnswerService {
  private readonly logger = new Logger('HelpAnswer');

  constructor(
    @Inject(HELP_MODEL_PORT) private readonly port: ModelPort | null,
    private readonly caps: HelpCaps,
  ) {}

  async answer(principal: Principal, body: HelpQuestionBody): Promise<HelpAnswerDto> {
    if (!this.port) throw switchedOff();
    const question = { question: body.question, pathname: body.pathname, roles: principal.roles };
    const admit = () => this.caps.admit(principal.tenantId, principal.sub);
    const { outcome, receipt } = await runHelpAnswer(question, this.port, { admit });
    // The receipt is the only thing kept (FR-H9, decision C3-D3): ids, codes, counters and identity, never the question, the answer or a digest of either.
    this.logger.log({ event: 'help-answer', tenantId: principal.tenantId, ...receipt }, 'Help answered');
    return outcome.kind === 'model' ? outcome : { kind: 'curated', answer: outcome.answer };
  }
}

@Controller('help')
@UseGuards(HelpModelGate)
export class HelpController {
  constructor(private readonly help: HelpAnswerService) {}

  /** 200 with the answer. Every signed-in role may ask: Help explains the product and never a patient. */
  @Post('answer')
  @HttpCode(200)
  @RateLimitClass('expensive')
  @Roles(...ROLES)
  answer(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(helpQuestionSchema)) body: HelpQuestionBody): Promise<HelpAnswerDto> {
    return this.help.answer(principal, body);
  }
}

@Module({
  controllers: [HelpController],
  providers: [
    HelpModelSwitch,
    HelpModelGate,
    HelpAnswerService,
    { provide: CLINICAL_HOLD_LIFTED, useFactory: () => clinicalHoldLifted(process.env) },
    { provide: HELP_MODEL_PORT, inject: [ENV, CLINICAL_HOLD_LIFTED], useFactory: helpModelPort },
    {
      provide: HelpCaps,
      inject: [ENV, { token: Database, optional: true }],
      useFactory: (env: Env, database?: Database) => {
        const limits = { tenantDaily: env.HELP_MODEL_TENANT_DAILY_CAP, fleetMonthly: env.HELP_MODEL_FLEET_MONTHLY_CAP };
        return database ? new PostgresHelpCaps(database, limits) : new InMemoryHelpCaps(limits);
      },
    },
  ],
})
export class HelpModule {}
