import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
  DrugList,
  OperationsBucket,
  OperationsDispositionsDto,
  OperationsKnowledgeDto,
  OperationsLedgerDto,
  OperationsMedicationListReviewDto,
  OperationsReviewQueueDto,
} from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import { LAB_KNOWLEDGE, SYNTHETIC_KNOWLEDGE } from '../lab-reports/evaluations.service';
import { PipelineSwitch } from '../lab-reports/pipeline-switch';
import { LedgerStatus } from '../ledger/ledger-status';
import { ReviewQueueService } from '../patient-identity/review-queue.service';
import { PgxOntologyService } from '../pgx-ontology/pgx-ontology.service';
import type { KnowledgeSet } from '../services/knowledge/knowledge-set';
import { LedgerRecordsRepository } from '../storage/ledger-records.repository';
import { OperationsRepository } from '../storage/operations.repository';

/** The verified medication drug list, as the patient-medications module provides it; null when none is installed. */
export const OPERATIONS_DRUG_LIST = Symbol('OPERATIONS_DRUG_LIST');

const bucket = (count: number, oldestAt: string | null): OperationsBucket => ({ count, oldestAt: count > 0 ? oldestAt : null });

/**
 * The medication-list review cadence (issue #246): the second Tuesday of the month at 09:00 America/Puerto_Rico. Puerto Rico
 * keeps UTC-4 all year, so the due instant is 13:00 UTC on that Tuesday. Fixed arithmetic, labelled as such wherever shown.
 */
export function medicationListReviewDue(year: number, month: number): Date {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const secondTuesday = 1 + ((2 - firstWeekday + 7) % 7) + 7;
  return new Date(Date.UTC(year, month, secondTuesday, 13, 0));
}

/** The next due instant after `now`, and whether the most recent one passed with no run recorded since it. */
export function medicationListReviewCadence(now: Date, lastRunAt: string | null): { nextDueAt: string; overdue: boolean } {
  const puertoRicoNow = new Date(now.getTime() - 4 * 3_600_000);
  const year = puertoRicoNow.getUTCFullYear();
  const month = puertoRicoNow.getUTCMonth();
  const thisMonth = medicationListReviewDue(year, month);
  const nextDue = thisMonth.getTime() > now.getTime() ? thisMonth : medicationListReviewDue(month === 11 ? year + 1 : year, (month + 1) % 12);
  const latestDue = thisMonth.getTime() <= now.getTime() ? thisMonth : medicationListReviewDue(month === 0 ? year - 1 : year, (month + 11) % 12);
  return { nextDueAt: nextDue.toISOString(), overdue: lastRunAt === null || Date.parse(lastRunAt) < latestDue.getTime() };
}

/**
 * The operations overview's reads (workflow item #12): counts and states for administrators, who hold no clinical role.
 * Every section reads through the service that owns the facts and narrows the answer to counts, ages and ids — a patient
 * label or a clinical value never crosses into these answers (D-1). Nothing here writes clinical state; the one write
 * records a medication-list review run.
 */
@Injectable()
export class OperationsService {
  constructor(
    private readonly queue: ReviewQueueService,
    private readonly ontology: PgxOntologyService,
    private readonly operations: OperationsRepository,
    private readonly pipeline: PipelineSwitch,
    private readonly ledgerStatus: LedgerStatus,
    @Inject(OPERATIONS_DRUG_LIST) private readonly drugList: DrugList | null,
    @Optional() private readonly ledgerRecords?: LedgerRecordsRepository,
    @Optional() @Inject(LAB_KNOWLEDGE) private readonly knowledge?: KnowledgeSet,
    @Optional() @Inject(SYNTHETIC_KNOWLEDGE) private readonly syntheticKnowledge?: KnowledgeSet,
  ) {}

  /** The review queues as counts. Off while the synthetic assessment is off, exactly as the review surface itself is. */
  async reviewQueue(principal: Principal): Promise<OperationsReviewQueueDto> {
    if (!this.pipeline.syntheticAssessment) return { state: 'off' };
    const counts = await this.queue.counts(principal);
    const quarantine = this.ledgerRecords ? await this.ledgerRecords.pageQuarantine(principal.tenantId, { offset: 0, limit: 1 }) : null;
    return {
      state: 'ready',
      patientLinks: bucket(counts.patientLinks.count, counts.patientLinks.oldestAt),
      findings: bucket(counts.findings.count, counts.findings.oldestAt),
      receiptsAwaitingEntry: bucket(counts.receiptsAwaitingEntry.count, counts.receiptsAwaitingEntry.oldestAt),
      quarantine: quarantine ? bucket(quarantine.total, quarantine.items[0]?.rejectedAt ?? null) : null,
    };
  }

  /** Current evaluations by work state, from the ledger store's aggregate. Off when the evaluation reads themselves are off. */
  async dispositions(principal: Principal): Promise<OperationsDispositionsDto> {
    if (!this.ledgerRecords || (!this.pipeline.enabled && !this.pipeline.syntheticAssessment)) return { state: 'off' };
    const counts = await this.ledgerRecords.operationsDispositionCounts(principal.tenantId, {
      labKnowledgeSetId: this.knowledge?.id ?? null,
      syntheticKnowledgeSetId: this.syntheticKnowledge?.id ?? null,
    });
    return {
      state: 'ready',
      held: bucket(counts.held.count, counts.held.oldestAt),
      heldResults: bucket(counts.heldResults.count, counts.heldResults.oldestAt),
      abstainedResults: bucket(counts.abstainedResults.count, counts.abstainedResults.oldestAt),
      noGuidelineResults: bucket(counts.noGuidelineResults.count, counts.noGuidelineResults.oldestAt),
      staleKnowledge: bucket(counts.staleKnowledge.count, counts.staleKnowledge.oldestAt),
    };
  }

  /** The live knowledge set, narrowed to id, mode, projected-at and counts (D-2: no signers cross the public boundary). */
  async knowledgeOverview(): Promise<OperationsKnowledgeDto> {
    const overview = await this.ontology.getOverview();
    return { knowledgeSet: overview.knowledgeSet, counts: overview.counts };
  }

  /** The last verification the record log earned, from its latest checkpoint. This read never verifies anything (D-3). */
  async ledger(principal: Principal): Promise<OperationsLedgerDto> {
    if (!this.ledgerRecords) return { state: 'not-available' };
    const checkpoint = await this.operations.latestLedgerCheckpoint(principal.tenantId);
    return {
      state: 'ready',
      readiness: this.ledgerStatus.readiness(),
      contained: this.ledgerStatus.isContained(principal.tenantId),
      lastVerifiedAt: checkpoint?.verifiedAt ?? null,
      mode: checkpoint?.mode ?? null,
      headSeq: checkpoint?.headSeq ?? null,
    };
  }

  async medicationListReview(principal: Principal): Promise<OperationsMedicationListReviewDto> {
    const lastRun = await this.operations.latestMedicationListReview(principal.tenantId);
    return {
      lastRun,
      currentList: this.drugList ? { version: this.drugList.version, ingredientCount: this.drugList.entries.length } : null,
      ...medicationListReviewCadence(new Date(), lastRun?.recordedAt ?? null),
    };
  }

  /** Records a run covering the list as installed now; the version and ingredient count are the server's, never the caller's. */
  async recordMedicationListReview(principal: Principal): Promise<OperationsMedicationListReviewDto> {
    if (!this.drugList) throw AppException.unavailable('The verified medication drug list is not installed, so a review run cannot be recorded against it.');
    await this.operations.recordMedicationListReview(principal.tenantId, principal.sub, this.drugList.version, this.drugList.entries.length);
    return this.medicationListReview(principal);
  }
}
