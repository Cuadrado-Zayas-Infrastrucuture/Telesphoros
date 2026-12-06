import { Controller, Get, Query } from '@nestjs/common';
import { CLINICAL_READ_ROLES } from '../auth/clinical-read';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { type PgxOntologyLookupQuery, pgxOntologyLookupQuerySchema } from './pgx-ontology.schemas';
import { type PgxOntologyLookupResult, type PgxOntologyOverview, PgxOntologyService } from './pgx-ontology.service';

@Controller('pgx-ontology')
@Roles(...CLINICAL_READ_ROLES)
export class PgxOntologyController {
  constructor(private readonly service: PgxOntologyService) {}

  @Get()
  getOverview(): Promise<PgxOntologyOverview> {
    return this.service.getOverview();
  }

  @Get('lookup')
  lookup(@Query(new ZodValidationPipe(pgxOntologyLookupQuerySchema)) query: PgxOntologyLookupQuery): Promise<PgxOntologyLookupResult> {
    return this.service.lookup(query);
  }
}
