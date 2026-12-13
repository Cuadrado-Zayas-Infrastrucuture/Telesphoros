import { Controller, Get, Query } from '@nestjs/common';
import {
  paginationQuerySchema,
  reviewQueueFindingsResponseSchema,
  reviewQueuePatientLinksResponseSchema,
  type Paginated,
  type PaginationQuery,
  type ReviewQueueFindingRow,
  type ReviewQueuePatientLinkRow,
  type ReviewQueueReceiptRow,
} from '@telesphoros/shared-types';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RequiresSyntheticAssessment } from '../lab-reports/pipeline-switch';
import { RateLimitClass } from '../rate-limit/rate-limit.decorators';
import { ReviewQueueService } from './review-queue.service';

/**
 * The production review surface's queues (workflow item #4, spec 04): the reports waiting for a reviewer, oldest first. Reviewer role
 * only, open only while SYNTHETIC_ASSESSMENT is on (the staging review path, D-1); with the switch off the gate answers 503
 * SERVICE_UNAVAILABLE, which the page renders as its off state. Rows carry counts, states and fixed words only — never a clinical value.
 */
@Controller('review')
@RequiresSyntheticAssessment()
export class ReviewQueueController {
  constructor(private readonly queue: ReviewQueueService) {}

  /** Reports whose link to their patient is undecided for the file they hold now. */
  @Get('patient-links')
  @Roles('reviewer')
  @RateLimitClass('expensive')
  async patientLinks(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery,
  ): Promise<Paginated<ReviewQueuePatientLinkRow>> {
    return reviewQueuePatientLinksResponseSchema.parse(await this.queue.listPatientLinks(principal, query));
  }

  /** Reports with a stored structured revision whose findings still need review, plus ingested receipts still awaiting structured entry. */
  @Get('findings')
  @Roles('reviewer')
  @RateLimitClass('expensive')
  async findings(
    @CurrentPrincipal() principal: Principal,
    @Query(new ZodValidationPipe(paginationQuerySchema)) query: PaginationQuery,
  ): Promise<Paginated<ReviewQueueFindingRow | ReviewQueueReceiptRow>> {
    return reviewQueueFindingsResponseSchema.parse(await this.queue.listFindings(principal, query));
  }
}
