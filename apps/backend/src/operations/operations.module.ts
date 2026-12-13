import { Module } from '@nestjs/common';
import { BUNDLED_DRUG_LIST } from '@telesphoros/shared-types/drug-list-data';
import { PatientIdentityModule } from '../patient-identity/patient-identity.module';
import { PgxOntologyModule } from '../pgx-ontology/pgx-ontology.module';
import { OperationsController } from './operations.controller';
import { OPERATIONS_DRUG_LIST, OperationsService } from './operations.service';

/**
 * The operations overview (workflow item #12). It reads through the review queue's and the ontology's own services and
 * narrows their answers for administrators; the pipeline switch, the ledger status and the knowledge sets come from the
 * global lab-report and ledger modules, and the repositories from the global storage module.
 */
@Module({
  imports: [PatientIdentityModule, PgxOntologyModule],
  controllers: [OperationsController],
  providers: [OperationsService, { provide: OPERATIONS_DRUG_LIST, useFactory: () => BUNDLED_DRUG_LIST }],
})
export class OperationsModule {}
