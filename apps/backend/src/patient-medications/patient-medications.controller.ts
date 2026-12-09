import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  type DrugRxcuiParam,
  drugListResponseSchema,
  drugResolveResponseSchema,
  drugRxcuiParamSchema,
  drugSearchQuerySchema,
  drugSearchResponseSchema,
  type DrugSearchQuery,
  type IdParam,
  idParamSchema,
  type PatientMedicationInput,
  patientMedicationInputSchema,
  type PatientMedicationsQuery,
  patientMedicationsQuerySchema,
  patientMedicationDtoSchema,
  patientMedicationsDtoSchema,
} from '@telesphoros/shared-types';
import { CLINICAL_READ_ROLES } from '../auth/clinical-read';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PatientMedicationsService } from './patient-medications.service';
@Controller('patients/:id/medications')
// Every response is checked against its strict schema here, at the boundary: a field the service adds by mistake is refused, not sent.
export class PatientMedicationsController {
  constructor(private readonly service: PatientMedicationsService) {}
  @Get()
  @Roles(...CLINICAL_READ_ROLES)
  async get(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Query(new ZodValidationPipe(patientMedicationsQuerySchema)) query: PatientMedicationsQuery,
  ) {
    return patientMedicationsDtoSchema.parse(await this.service.read(principal, id, query));
  }
  @Post()
  @Roles('clinician')
  @HttpCode(201)
  async record(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Body(new ZodValidationPipe(patientMedicationInputSchema)) body: PatientMedicationInput,
  ) {
    return patientMedicationDtoSchema.parse(await this.service.record(principal, id, body));
  }
  /** The list's identity, for the medication form's version and the list-information panel. */
  @Get('drugs')
  @Roles(...CLINICAL_READ_ROLES)
  async drugList(@CurrentPrincipal() principal: Principal, @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam) {
    return drugListResponseSchema.parse(await this.service.drugList(principal, id));
  }
  // The static `search` route is declared before `drugs/:rxcui`, so `search` is never read as a code.
  @Get('drugs/search')
  @Roles(...CLINICAL_READ_ROLES)
  async searchDrugs(
    @CurrentPrincipal() principal: Principal,
    @Param(new ZodValidationPipe(idParamSchema)) { id }: IdParam,
    @Query(new ZodValidationPipe(drugSearchQuerySchema)) query: DrugSearchQuery,
  ) {
    return drugSearchResponseSchema.parse(await this.service.searchDrugs(principal, id, query));
  }
  @Get('drugs/:rxcui')
  @Roles(...CLINICAL_READ_ROLES)
  async resolveDrug(@CurrentPrincipal() principal: Principal, @Param(new ZodValidationPipe(drugRxcuiParamSchema)) { id, rxcui }: DrugRxcuiParam) {
    return drugResolveResponseSchema.parse(await this.service.resolveDrug(principal, id, rxcui));
  }
}
