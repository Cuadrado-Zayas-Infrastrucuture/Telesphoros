import { StructuredRevisionsRepository, UnavailableStructuredRevisionsRepository } from './structured-revisions.repository';
import { PostgresStructuredRevisionsRepository } from './postgres/structured-revisions.repository';
import { PatientFollowupsRepository, UnavailablePatientFollowupsRepository } from './patient-followups.repository';
import { PostgresPatientFollowupsRepository } from './postgres/patient-followups.repository';
import { TreatmentEpisodesRepository, UnavailableTreatmentEpisodesRepository } from './treatment-episodes.repository';
import { PostgresTreatmentEpisodesRepository } from './postgres/treatment-episodes.repository';
import { PatientMedicationsRepository, UnavailablePatientMedicationsRepository } from './patient-medications.repository';
import { PostgresPatientMedicationsRepository } from './postgres/patient-medications.repository';
import { type DynamicModule, Global, Module, type Provider } from '@nestjs/common';
import { Database } from '../db/database';
import { InMemorySecurityAuditStore, PostgresSecurityAuditStore, SecurityAuditStore } from '../auth/security-audit';
import type { Env } from '../config/env';
import { LedgerRecordsRepository } from './ledger-records.repository';
import { InMemorySecurityEvents, PostgresSecurityEvents, SecurityEvents } from '../security-events/security-events';
import { MemberAdminRepository } from './member-admin.repository';
import { PostgresMemberAdminRepository } from './postgres/member-admin.repository';
import { InMemoryMembershipRepository, MembershipRepository } from './membership.repository';
import { PostgresMembershipRepository } from './postgres/membership.repository';
import { PostgresLedgerRecordsRepository } from './postgres/ledger-records.repository';
import { PostgresPatientDemographicsRepository } from './postgres/patient-demographics.repository';
import { PatientDemographicsRepository, UnavailablePatientDemographicsRepository } from './patient-demographics.repository';
import { InMemoryPatientsRepository, PatientsRepository } from './patients.repository';
import { PostgresPatientIdentifiersRepository } from './postgres/patient-identifiers.repository';
import { PostgresPatientsRepository } from './postgres/patients.repository';
import { InMemoryPatientIdentifiersRepository, PatientIdentifiersRepository } from './patient-identifiers.repository';
import { PostgresReportsRepository } from './postgres/reports.repository';
import { InMemoryReportsRepository, ReportsRepository } from './reports.repository';
import { PostgresUsageRepository } from './postgres/usage.repository';
import { InMemoryUsageRepository, UsageRepository } from './usage.repository';
import { InMemoryLabOrdersRepository, LabOrdersRepository, PostgresLabOrdersRepository } from '../lab-orders/lab-orders.repository';
import { NoopPgxOntologyRepository, PgxOntologyRepository, PostgresPgxOntologyRepository } from '../pgx-ontology/pgx-ontology.repository';
import { InMemoryOperationsRepository, OperationsRepository } from './operations.repository';
import { PostgresOperationsRepository } from './postgres/operations.repository';

/**
 * The one place that decides which persistence backs the repositories. Controllers and services
 * only ever see the abstract repository classes, so swapping the store changes nothing above it.
 */
@Global()
@Module({})
export class StorageModule {
  static register(env: Env): DynamicModule {
    const repositories = [
      PatientsRepository,
      PatientDemographicsRepository,
      PatientMedicationsRepository,
      PatientFollowupsRepository,
      TreatmentEpisodesRepository,
      StructuredRevisionsRepository,
      PatientIdentifiersRepository,
      ReportsRepository,
      MembershipRepository,
      MemberAdminRepository,
      SecurityEvents,
      UsageRepository,
      LabOrdersRepository,
      PgxOntologyRepository,
      OperationsRepository,
    ];

    if (env.STORAGE_DRIVER === 'postgres') {
      const providers: Provider[] = [
        // useFactory, so the pool is created (and later closed) by Nest's lifecycle.
        { provide: Database, useFactory: () => new Database({ url: env.DATABASE_URL!, ssl: env.DATABASE_SSL, max: env.DATABASE_POOL_MAX }) },
        { provide: SecurityAuditStore, useClass: PostgresSecurityAuditStore },
        { provide: PatientsRepository, useClass: PostgresPatientsRepository },
        { provide: PatientDemographicsRepository, useClass: PostgresPatientDemographicsRepository },
        { provide: PatientMedicationsRepository, useClass: PostgresPatientMedicationsRepository },
        { provide: PatientFollowupsRepository, useClass: PostgresPatientFollowupsRepository },
        { provide: TreatmentEpisodesRepository, useClass: PostgresTreatmentEpisodesRepository },
        { provide: StructuredRevisionsRepository, useClass: PostgresStructuredRevisionsRepository },
        { provide: PatientIdentifiersRepository, useClass: PostgresPatientIdentifiersRepository },
        { provide: ReportsRepository, useClass: PostgresReportsRepository },
        { provide: MembershipRepository, useClass: PostgresMembershipRepository },
        { provide: MemberAdminRepository, useClass: PostgresMemberAdminRepository },
        { provide: SecurityEvents, useClass: PostgresSecurityEvents },
        { provide: UsageRepository, useClass: PostgresUsageRepository },
        { provide: LabOrdersRepository, useClass: PostgresLabOrdersRepository },
        { provide: PgxOntologyRepository, useClass: PostgresPgxOntologyRepository },
        { provide: OperationsRepository, useClass: PostgresOperationsRepository },
        // The ledger's guarantees are database guarantees: there is deliberately no in-memory version.
        { provide: LedgerRecordsRepository, useClass: PostgresLedgerRecordsRepository },
      ];
      return { module: StorageModule, providers, exports: [Database, SecurityAuditStore, ...repositories, LedgerRecordsRepository] };
    }

    return {
      module: StorageModule,
      providers: [
        { provide: SecurityAuditStore, useClass: InMemorySecurityAuditStore },
        { provide: PatientsRepository, useClass: InMemoryPatientsRepository },
        // Demographics are ledger records and the ledger exists only on PostgreSQL: here lists show no coded fields and the routes answer 503.
        { provide: PatientDemographicsRepository, useClass: UnavailablePatientDemographicsRepository },
        { provide: PatientMedicationsRepository, useClass: UnavailablePatientMedicationsRepository },
        { provide: PatientFollowupsRepository, useClass: UnavailablePatientFollowupsRepository },
        { provide: TreatmentEpisodesRepository, useClass: UnavailableTreatmentEpisodesRepository },
        { provide: StructuredRevisionsRepository, useClass: UnavailableStructuredRevisionsRepository },
        { provide: PatientIdentifiersRepository, useClass: InMemoryPatientIdentifiersRepository },
        { provide: ReportsRepository, useClass: InMemoryReportsRepository },
        { provide: MembershipRepository, useClass: InMemoryMembershipRepository },
        { provide: MemberAdminRepository, useExisting: MembershipRepository },
        { provide: SecurityEvents, useClass: InMemorySecurityEvents },
        // Reads the same in-memory report rows the reports routes write.
        { provide: UsageRepository, useFactory: (reports: InMemoryReportsRepository) => new InMemoryUsageRepository(reports), inject: [ReportsRepository] },
        { provide: LabOrdersRepository, useClass: InMemoryLabOrdersRepository },
        { provide: PgxOntologyRepository, useClass: NoopPgxOntologyRepository },
        { provide: OperationsRepository, useClass: InMemoryOperationsRepository },
      ],
      exports: [SecurityAuditStore, ...repositories],
    };
  }
}
