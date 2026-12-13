/** The latest ledger checkpoint for a tenant: when a verification last succeeded, and how far it walked. */
export interface LedgerCheckpointFact {
  verifiedAt: string;
  mode: 'full' | 'tail';
  headSeq: string;
}

/** One recorded medication-list review run (issue #246), as stored. */
export interface MedicationListReviewFact {
  recordedAt: string;
  recordedBy: string;
  listVersion: string;
  ingredientCount: number;
}

/**
 * The operations overview's own reads and its one write (workflow item #12). Counts, states and organisational records only:
 * nothing here reads a clinical value. Every method takes the tenant as authenticated application code knows it, never from
 * a request.
 */
export abstract class OperationsRepository {
  /**
   * The tenant's latest ledger checkpoint, or null when none exists — or when this store has no ledger to read, which the
   * caller tells apart by whether the ledger records repository exists at all.
   */
  abstract latestLedgerCheckpoint(tenantId: string): Promise<LedgerCheckpointFact | null>;
  /** The most recent recorded medication-list review run for the tenant, or null when none has been recorded. */
  abstract latestMedicationListReview(tenantId: string): Promise<MedicationListReviewFact | null>;
  /** Records a run now, by this member, covering this list. Append-only: a run is never edited or removed. */
  abstract recordMedicationListReview(tenantId: string, recordedBy: string, listVersion: string, ingredientCount: number): Promise<MedicationListReviewFact>;
}

/**
 * The in-memory store has no ledger (the ledger is PostgreSQL only), so it reports no checkpoint. Medication-list review runs
 * are kept in memory, as the lab orders are: this tier is for development and tests, and a restart forgets them.
 */
export class InMemoryOperationsRepository extends OperationsRepository {
  private readonly runs = new Map<string, MedicationListReviewFact[]>();

  async latestLedgerCheckpoint(): Promise<LedgerCheckpointFact | null> {
    return null;
  }

  async latestMedicationListReview(tenantId: string): Promise<MedicationListReviewFact | null> {
    const runs = this.runs.get(tenantId) ?? [];
    return runs.length > 0 ? runs[runs.length - 1]! : null;
  }

  async recordMedicationListReview(tenantId: string, recordedBy: string, listVersion: string, ingredientCount: number): Promise<MedicationListReviewFact> {
    const run: MedicationListReviewFact = { recordedAt: new Date().toISOString(), recordedBy, listVersion, ingredientCount };
    const runs = this.runs.get(tenantId) ?? [];
    runs.push(run);
    this.runs.set(tenantId, runs);
    return run;
  }
}
