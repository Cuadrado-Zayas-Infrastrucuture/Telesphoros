import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, Param, Post, Query } from '@nestjs/common';
import {
  idParamSchema,
  TREATMENT_EPISODE_WRITES_PAUSED,
  treatmentEpisodeInputSchema,
  treatmentEpisodeParamSchema,
  treatmentEpisodeQuerySchema,
  treatmentEpisodeSummaryQuerySchema,
  treatmentObservationInputSchema,
  treatmentObservationQuerySchema,
  type IdParam,
  type TreatmentEpisodeAvailability,
  type TreatmentEpisodeInput,
  type TreatmentEpisodeParam,
  type TreatmentEpisodeQuery,
  type TreatmentObservationInput,
  type TreatmentObservationQuery,
} from '@telesphoros/shared-types';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ENV, type Env } from '../config/env';
import { PatientsRepository } from '../storage/patients.repository';
import { TreatmentEpisodesRepository } from '../storage/treatment-episodes.repository';

@Injectable()
class TreatmentEpisodesService {
  constructor(
    readonly records: TreatmentEpisodesRepository,
    private readonly patients: PatientsRepository,
    @Inject(ENV) private readonly env: Env,
  ) {}

  recordingEnabled() {
    return this.env.TREATMENT_EPISODE_WRITES === 'enabled' && (this.env.NODE_ENV !== 'production' || this.env.SYNTHETIC_ASSESSMENT === 'enabled');
  }

  async patient(principal: Principal, id: string) {
    if (!(await this.patients.findById(principal.tenantId, id))) throw AppException.notFound('Patient not found.');
  }

  private assertRecordingEnabled() {
    if (!this.recordingEnabled()) {
      const message = 'Treatment episode recording is paused. Your entries can be retried later.';
      throw AppException.unavailable(message, [{ field: 'request', reason: TREATMENT_EPISODE_WRITES_PAUSED, message }]);
    }
  }

  async recordEpisode(principal: Principal, patientId: string, input: TreatmentEpisodeInput) {
    await this.patient(principal, patientId);
    this.assertRecordingEnabled();
    return this.records.recordEpisode(principal.tenantId, principal.sub, patientId, input);
  }

  async recordObservation(principal: Principal, patientId: string, episodeId: string, input: TreatmentObservationInput) {
    await this.patient(principal, patientId);
    this.assertRecordingEnabled();
    return this.records.recordObservation(principal.tenantId, principal.sub, patientId, episodeId, input);
  }
}

@Controller('patients/:id/treatment-episodes')
class PatientTreatmentEpisodesController {
  constructor(private readonly service: TreatmentEpisodesService) {}

  @Get()
  @Roles('clinician', 'reviewer')
  async listEpisodes(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Query(new ZodValidationPipe(treatmentEpisodeQuerySchema)) query: TreatmentEpisodeQuery,
  ) {
    await this.service.patient(principal, id);
    return this.service.records.listEpisodes(principal.tenantId, id, query);
  }

  @Post()
  @Roles('clinician')
  @HttpCode(201)
  recordEpisode(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Body(new ZodValidationPipe(treatmentEpisodeInputSchema)) input: TreatmentEpisodeInput,
  ) {
    return this.service.recordEpisode(principal, id, input);
  }

  @Get(':episodeId/observations')
  @Roles('clinician', 'reviewer')
  async listObservations(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(treatmentEpisodeParamSchema)) { id, episodeId }: TreatmentEpisodeParam,
    @Query(new ZodValidationPipe(treatmentObservationQuerySchema)) query: TreatmentObservationQuery,
  ) {
    await this.service.patient(principal, id);
    return this.service.records.listObservations(principal.tenantId, id, episodeId, query);
  }

  @Post(':episodeId/observations')
  @Roles('clinician')
  @HttpCode(201)
  recordObservation(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(treatmentEpisodeParamSchema)) { id, episodeId }: TreatmentEpisodeParam,
    @Body(new ZodValidationPipe(treatmentObservationInputSchema)) input: TreatmentObservationInput,
  ) {
    return this.service.recordObservation(principal, id, episodeId, input);
  }
}

@Controller('treatment-episodes')
class TreatmentEpisodesController {
  constructor(private readonly service: TreatmentEpisodesService) {}

  @Get('availability')
  @Roles('clinician', 'reviewer')
  availability(): TreatmentEpisodeAvailability {
    return { recording: this.service.recordingEnabled() ? 'enabled' : 'paused' };
  }

  @Get('summary')
  @Roles('clinician', 'reviewer')
  summary(@CurrentPrincipal() principal: Principal, @Query(new ZodValidationPipe(treatmentEpisodeSummaryQuerySchema)) _query: Record<string, never>) {
    void _query;
    return this.service.records.summary(principal.tenantId);
  }
}

@Module({ controllers: [PatientTreatmentEpisodesController, TreatmentEpisodesController], providers: [TreatmentEpisodesService] })
export class TreatmentEpisodesModule {}
