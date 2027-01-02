import { PatientFollowupsModule } from './patient-followups/patient-followups.module';
import { TreatmentEpisodesModule } from './treatment-episodes/treatment-episodes.module';
import { GenomicProfileModule } from './genomic-profile/genomic-profile.module';
import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { InputBoundaryInterceptor } from './common/input-boundary.interceptor';
import { AuthModule } from './auth/auth.module';
import { SecurityAuditInterceptor } from './auth/security-audit.interceptor';
import { ConfigModule } from './config/config.module';
import { ENV, type Env } from './config/env';
import { GeneModifiersModule } from './gene-modifiers/gene-modifiers.module';
import { HealthModule } from './health/health.module';
import { LabReportsModule } from './lab-reports/lab-reports.module';
import { LedgerModule } from './ledger/ledger.module';
import { pinoHttpOptions } from './logger-options';
import { MeModule } from './me/me.module';
import { MembersModule } from './members/members.module';
import { ObjectStorageModule } from './object-storage/object-storage.module';
import type { RecoveryObjectStorage } from './object-storage/recovery-object-storage';
import { PatientMedicationsModule } from './patient-medications/patient-medications.module';
import { PatientDemographicsModule } from './patient-demographics/patient-demographics.module';
import { PatientIdentityModule } from './patient-identity/patient-identity.module';
import { PatientMergeModule } from './patient-merge/patient-merge.module';
import { PatientsModule } from './patients/patients.module';
import { ReportsModule } from './reports/reports.module';
import { StorageModule } from './storage/storage.module';
import { UsageModule } from './usage/usage.module';
import { AccessReviewModule } from './access-review/access-review.module';
import { HelpModule } from './help/help.module';
import { LabOrdersModule } from './lab-orders/lab-orders.module';
import { PgxAiContextModule } from './pgx-ai-context/pgx-ai-context.module';
import { PgxOntologyModule } from './pgx-ontology/pgx-ontology.module';
import { OperationsModule } from './operations/operations.module';

@Module({})
export class AppModule {
  static register(env: Env, recovery?: RecoveryObjectStorage): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        LoggerModule.forRootAsync({
          inject: [ENV],
          useFactory: (config: Env) => ({
            pinoHttp: pinoHttpOptions(config),
          }),
        }),
        AuthModule,
        LedgerModule,
        StorageModule.register(env),
        ObjectStorageModule.register(env, recovery),
        LabReportsModule,
        GeneModifiersModule,
        PatientsModule,
        PatientDemographicsModule,
        PatientMedicationsModule,
        GenomicProfileModule,
        PatientFollowupsModule,
        TreatmentEpisodesModule,
        PatientIdentityModule,
        PatientMergeModule,
        ReportsModule,
        HealthModule,
        MeModule,
        MembersModule,
        UsageModule,
        AccessReviewModule,
        HelpModule,
        LabOrdersModule,
        PgxAiContextModule,
        PgxOntologyModule,
        OperationsModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        { provide: APP_INTERCEPTOR, useClass: SecurityAuditInterceptor },
        { provide: APP_INTERCEPTOR, useClass: InputBoundaryInterceptor },
      ],
    };
  }
}
