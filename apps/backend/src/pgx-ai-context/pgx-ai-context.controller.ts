import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { type IdParam, idParamSchema } from '@telesphoros/shared-types';
import { CLINICAL_READ_ROLES } from '../auth/clinical-read';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequiresPipelineOrSyntheticAssessment } from '../lab-reports/pipeline-switch';
import {
  type PgxAiContextQuery,
  pgxAiContextQuerySchema,
  type PgxAiContextResponse,
  pgxAiContextResponseSchema,
  type VerifyPgxDraftBody,
  verifyPgxDraftBodySchema,
  type VerifyPgxDraftResponse,
  verifyPgxDraftResponseSchema,
  type ZoneKGroundingQueryParams,
  zoneKGroundingQuerySchema,
  type ZoneKGroundingResponse,
  zoneKGroundingResponseSchema,
} from './pgx-ai-context.schemas';
import { PgxAiContextService } from './pgx-ai-context.service';

/**
 * Spec 065: Deterministic PGx AI Context assembly, P1-P5 and S1-S6 draft verification, and zero-PHI Zone K grounding lookup.
 * Read-only, gated by the same pipeline/synthetic-assessment switch and clinical read roles as GenomicProfileController.
 */
@Controller()
@RequiresPipelineOrSyntheticAssessment()
export class PgxAiContextController {
  constructor(private readonly service: PgxAiContextService) {}

  @Get('patients/:id/pgx-ai-context')
  @Roles(...CLINICAL_READ_ROLES)
  async getContext(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Query(new ZodValidationPipe(pgxAiContextQuerySchema)) query: PgxAiContextQuery,
  ): Promise<PgxAiContextResponse> {
    return pgxAiContextResponseSchema.parse(await this.service.assembleForPatient(principal, id, query));
  }

  @Post('patients/:id/pgx-ai-context/verify-draft')
  @HttpCode(HttpStatus.OK)
  @Roles(...CLINICAL_READ_ROLES)
  async verifyDraft(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Body(new ZodValidationPipe(verifyPgxDraftBodySchema)) body: VerifyPgxDraftBody,
  ): Promise<VerifyPgxDraftResponse> {
    return verifyPgxDraftResponseSchema.parse(await this.service.verifyDraftForPatient(principal, id, body));
  }

  @Get('pgx-ai-context/grounding')
  @Roles(...CLINICAL_READ_ROLES)
  getGrounding(@Query(new ZodValidationPipe(zoneKGroundingQuerySchema)) query: ZoneKGroundingQueryParams): ZoneKGroundingResponse {
    return zoneKGroundingResponseSchema.parse(this.service.searchZoneKGrounding(query));
  }
}
