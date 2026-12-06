import { Body, Controller, Param, Post, Res } from '@nestjs/common';
import { type EvaluationDto, type IdParam, idParamSchema, type StructuredAssessmentRequest, structuredAssessmentRequestSchema } from '@telesphoros/shared-types';
import type { Response } from 'express';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RateLimitClass } from '../rate-limit/rate-limit.decorators';
import { EvaluationsService } from './evaluations.service';
import { RequiresSyntheticAssessment } from './pipeline-switch';

const CAN_ASSESS = ['clinician', 'reviewer'] as const;

/**
 * `POST /reports/:id/structured-assessment`: assesses the stored structured revision of a report against the synthetic knowledge (032 S3). Open only
 * while SYNTHETIC_ASSESSMENT is on, and never part of the pipeline. The body is optional (`{}` or omitted runs context-free); when supplied,
 * `context` carries Schema 1.4 clinical context predicates (`indicationCode`, `population`, `route`) bound immutably into the evaluation record.
 */
@Controller('reports')
@RequiresSyntheticAssessment()
export class StructuredAssessmentController {
  constructor(private readonly evaluations: EvaluationsService) {}

  /** 201 for a new assessment, 200 when the same assessment (same revision, reviews, knowledge, context and build) already exists. */
  @Post(':id/structured-assessment')
  @RateLimitClass('expensive')
  @Roles(...CAN_ASSESS)
  async create(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Body(new ZodValidationPipe(structuredAssessmentRequestSchema)) body: StructuredAssessmentRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<EvaluationDto> {
    const { evaluation, created } = await this.evaluations.assessStructured(principal, id, body.context);
    res.status(created ? 201 : 200);
    return evaluation;
  }
}
