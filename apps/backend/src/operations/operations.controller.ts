import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  medicationListReviewRecordSchema,
  operationsDispositionsDtoSchema,
  operationsKnowledgeDtoSchema,
  operationsLedgerDtoSchema,
  operationsMedicationListReviewDtoSchema,
  operationsReviewQueueDtoSchema,
  type MedicationListReviewRecord,
  type OperationsDispositionsDto,
  type OperationsKnowledgeDto,
  type OperationsLedgerDto,
  type OperationsMedicationListReviewDto,
  type OperationsReviewQueueDto,
} from '@telesphoros/shared-types';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RateLimitClass } from '../rate-limit/rate-limit.decorators';
import { OperationsService } from './operations.service';

/**
 * The operations overview (workflow item #12): the caller's own organization's queues, dispositions, knowledge set, ledger
 * verification and medication-list review cadence, for its administrators. Counts and states only — nothing clinical and no
 * patient labels, so it suits the `admin` role, which sees no clinical data. Each section is its own read, so one failing
 * section never takes the page with it. There is no organization argument: it is always the caller's.
 */
@Controller('operations')
@Roles('admin')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  /** The review queues as counts. The scan behind it is the review surface's own, so it carries the expensive class. */
  @Get('review-queue')
  @RateLimitClass('expensive')
  async reviewQueue(@CurrentPrincipal() principal: Principal): Promise<OperationsReviewQueueDto> {
    return operationsReviewQueueDtoSchema.parse(await this.operations.reviewQueue(principal));
  }

  @Get('dispositions')
  async dispositions(@CurrentPrincipal() principal: Principal): Promise<OperationsDispositionsDto> {
    return operationsDispositionsDtoSchema.parse(await this.operations.dispositions(principal));
  }

  @Get('knowledge')
  async knowledge(): Promise<OperationsKnowledgeDto> {
    return operationsKnowledgeDtoSchema.parse(await this.operations.knowledgeOverview());
  }

  @Get('ledger')
  async ledger(@CurrentPrincipal() principal: Principal): Promise<OperationsLedgerDto> {
    return operationsLedgerDtoSchema.parse(await this.operations.ledger(principal));
  }

  @Get('medication-list-review')
  async medicationListReview(@CurrentPrincipal() principal: Principal): Promise<OperationsMedicationListReviewDto> {
    return operationsMedicationListReviewDtoSchema.parse(await this.operations.medicationListReview(principal));
  }

  /** Records a medication-list review run (issue #246). Any administrator may record one (D-4). */
  @Post('medication-list-review')
  async recordMedicationListReview(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(medicationListReviewRecordSchema)) _body: MedicationListReviewRecord,
  ): Promise<OperationsMedicationListReviewDto> {
    void _body; // The empty body contract is validated by the pipe; the server fills in the run.
    return operationsMedicationListReviewDtoSchema.parse(await this.operations.recordMedicationListReview(principal));
  }
}
