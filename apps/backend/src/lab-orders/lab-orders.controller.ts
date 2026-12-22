import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LabOrdersService } from './lab-orders.service';
import {
  createLabOrderSchema,
  ingestFhirBodySchema,
  ingestHl7BodySchema,
  listLabOrdersQuerySchema,
  type CreateLabOrderInput,
  type IngestFhirBody,
  type IngestHl7Body,
  type ListLabOrdersQuery,
} from './lab-orders.schemas';

/**
 * Spec 057: Tenant-scoped PGx electronic lab ordering (FHIR R4 / HL7 v2 OML^O21)
 * and fail-closed structured result ingestion (FHIR R4 Genomics 3.0.0 / HL7 v2 ORU^R01).
 * Synthetic-only (`clinicalUse: "not-approved"`, `actionable: false`); no live external lab dispatch.
 */
@Controller('lab-orders')
export class LabOrdersController {
  constructor(private readonly service: LabOrdersService) {}

  @Post()
  @Roles('clinician')
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(createLabOrderSchema)) body: CreateLabOrderInput) {
    return this.service.createOrder(principal.tenantId, principal.sub, body);
  }

  @Get()
  @Roles('clinician', 'reviewer')
  list(@CurrentPrincipal() principal: Principal, @Query(new ZodValidationPipe(listLabOrdersQuerySchema)) query: ListLabOrdersQuery) {
    return this.service.listOrders(principal.tenantId, query, principal.sub);
  }

  @Get(':id')
  @Roles('clinician', 'reviewer')
  getOne(@CurrentPrincipal() principal: Principal, @Param('id', new ZodValidationPipe(z.uuid())) id: string) {
    return this.service.getOrder(principal.tenantId, id);
  }

  @Post('ingest/fhir')
  @Roles('clinician')
  @HttpCode(HttpStatus.CREATED)
  ingestFhir(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(ingestFhirBodySchema)) body: IngestFhirBody) {
    return this.service.ingestFhir(principal.tenantId, principal.sub, body.payload, {
      ...(body.assayManifest ? { assayManifest: body.assayManifest } : {}),
      ...(body.biogeographicalGroup ? { biogeographicalGroup: body.biogeographicalGroup } : {}),
      ...(body.failedLociByGene ? { failedLociByGene: body.failedLociByGene } : {}),
      ...(body.cnvRegionCountsByGene ? { cnvRegionCountsByGene: body.cnvRegionCountsByGene } : {}),
    });
  }

  @Post('ingest/hl7')
  @Roles('clinician')
  @HttpCode(HttpStatus.CREATED)
  ingestHl7(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(ingestHl7BodySchema)) body: IngestHl7Body) {
    return this.service.ingestHl7(principal.tenantId, principal.sub, body.message, {
      ...(body.assayManifest ? { assayManifest: body.assayManifest } : {}),
      ...(body.biogeographicalGroup ? { biogeographicalGroup: body.biogeographicalGroup } : {}),
      ...(body.failedLociByGene ? { failedLociByGene: body.failedLociByGene } : {}),
      ...(body.cnvRegionCountsByGene ? { cnvRegionCountsByGene: body.cnvRegionCountsByGene } : {}),
    });
  }
}
