import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Database } from '../../db/database';
import { type LedgerCheckpointFact, type MedicationListReviewFact, OperationsRepository } from '../operations.repository';

/**
 * The operations overview on PostgreSQL. Row-level security already limits every row to the caller's tenant; each query
 * states the tenant filter too. The checkpoint read is the lightweight last-verified read of spec 12 §6.3: it reads the
 * checkpoint a successful verification recorded, and never verifies anything itself.
 */
@Injectable()
export class PostgresOperationsRepository extends OperationsRepository {
  constructor(private readonly db: Database) {
    super();
  }

  latestLedgerCheckpoint(tenantId: string): Promise<LedgerCheckpointFact | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ created_at: Date; mode: 'full' | 'tail'; up_to_seq: string }>(
        'SELECT created_at, mode, up_to_seq::text AS up_to_seq FROM ledger_checkpoints WHERE tenant_id = $1 ORDER BY up_to_seq DESC LIMIT 1',
        [tenantId],
      );
      const row = rows[0];
      return row ? { verifiedAt: row.created_at.toISOString(), mode: row.mode, headSeq: row.up_to_seq } : null;
    });
  }

  latestMedicationListReview(tenantId: string): Promise<MedicationListReviewFact | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ recorded_at: Date; recorded_by: string; list_version: string; ingredient_count: number }>(
        'SELECT recorded_at, recorded_by, list_version, ingredient_count FROM medication_list_reviews WHERE tenant_id = $1 ORDER BY recorded_at DESC, seq DESC LIMIT 1',
        [tenantId],
      );
      const row = rows[0];
      return row ? { recordedAt: row.recorded_at.toISOString(), recordedBy: row.recorded_by, listVersion: row.list_version, ingredientCount: row.ingredient_count } : null;
    });
  }

  recordMedicationListReview(tenantId: string, recordedBy: string, listVersion: string, ingredientCount: number): Promise<MedicationListReviewFact> {
    return this.db.withTenant(
      tenantId,
      async (client) => {
        const { rows } = await client.query<{ recorded_at: Date }>(
          'INSERT INTO medication_list_reviews (id, tenant_id, recorded_by, list_version, ingredient_count) VALUES ($1, $2, $3, $4, $5) RETURNING recorded_at',
          [randomUUID(), tenantId, recordedBy, listVersion, ingredientCount],
        );
        return { recordedAt: rows[0]!.recorded_at.toISOString(), recordedBy, listVersion, ingredientCount };
      },
      { actor: recordedBy },
    );
  }
}
