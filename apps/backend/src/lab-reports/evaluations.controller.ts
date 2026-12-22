import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import { type EvaluationContext as CpicEvaluationContext, evaluationContextSchema } from '@telesphoros/cpic-schema';
import { z } from 'zod';
import {
  type EvaluationCreate,
  evaluationCreateSchema,
  type EvaluationDto,
  type EvaluationListQuery,
  evaluationListQuerySchema,
  type EvaluationSummaryDto,
  type KnowledgeDiffDto,
  type Paginated,
  type IdParam,
  idParamSchema,
} from '@telesphoros/shared-types';
import type { Response } from 'express';
import { CLINICAL_READ_ROLES } from '../auth/clinical-read';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { EvaluationsService } from './evaluations.service';
import { RequiresPipeline, RequiresPipelineOrSyntheticAssessment } from './pipeline-switch';
import { RateLimitClass } from '../rate-limit/rate-limit.decorators';

const CAN_EVALUATE = ['clinician', 'reviewer'] as const;

const STRICT_DECIMAL_QUERY = /^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/;
const knowledgeDiffQuerySchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const record = { ...(raw as Record<string, unknown>) };
  if (typeof record.ageYears === 'string' && STRICT_DECIMAL_QUERY.test(record.ageYears)) {
    record.ageYears = Number(record.ageYears);
  }
  if (typeof record.weightKg === 'string' && STRICT_DECIMAL_QUERY.test(record.weightKg)) {
    record.weightKg = Number(record.weightKg);
  }
  if (record.alternativesAvailable === 'true') record.alternativesAvailable = true;
  else if (record.alternativesAvailable === 'false') record.alternativesAvailable = false;
  if (record.dailyDose && typeof record.dailyDose === 'object' && !Array.isArray(record.dailyDose)) {
    const dose = { ...(record.dailyDose as Record<string, unknown>) };
    if (typeof dose.value === 'string' && STRICT_DECIMAL_QUERY.test(dose.value)) {
      dose.value = Number(dose.value);
    }
    record.dailyDose = dose;
  }
  return record;
}, evaluationContextSchema);

/** `POST /reports/:id/evaluations`: the report-side route of the pipeline's last step. */
@Controller('reports')
@RequiresPipeline()
export class ReportEvaluationController {
  constructor(private readonly evaluations: EvaluationsService) {}

  /** 201 for a new evaluation, 200 when the same evaluation (same capture, decision, knowledge and build) already exists. */
  @Post(':id/evaluations')
  @RateLimitClass('expensive')
  @Roles(...CAN_EVALUATE)
  async create(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Body(new ZodValidationPipe(evaluationCreateSchema)) body: EvaluationCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<EvaluationDto> {
    const { evaluation, created } = await this.evaluations.create(principal, id, body);
    res.status(created ? 201 : 200);
    return evaluation;
  }
}

/** The reads only: open with the pipeline or the synthetic structured assessment, because they need neither the reader nor the knowledge. */
@Controller('evaluations')
@RequiresPipelineOrSyntheticAssessment()
export class EvaluationsController {
  constructor(private readonly evaluations: EvaluationsService) {}

  @Get()
  @Roles(...CLINICAL_READ_ROLES)
  list(@CurrentPrincipal() principal: Principal, @Query(new ZodValidationPipe(evaluationListQuerySchema)) query: EvaluationListQuery): Promise<Paginated<EvaluationSummaryDto>> {
    return this.evaluations.list(principal, query);
  }

  @Get(':id/knowledge-diff')
  @Roles(...CLINICAL_READ_ROLES)
  knowledgeDiff(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Query(new ZodValidationPipe(knowledgeDiffQuerySchema)) query: CpicEvaluationContext,
  ): Promise<KnowledgeDiffDto> {
    return this.evaluations.knowledgeDiff(principal, id, query);
  }

  @Get(':id')
  @Roles(...CLINICAL_READ_ROLES)
  get(@CurrentPrincipal() principal: Principal, @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam): Promise<EvaluationDto> {
    return this.evaluations.get(principal, id);
  }
}
