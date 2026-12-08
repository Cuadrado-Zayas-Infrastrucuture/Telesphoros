import type { Client } from 'pg';
import type { LedgerGate } from '../ledger/ledger-status';
import { appendEvent, newId } from '../ledger/ledger-writer';
import {
  TenantUseTermsError,
  validateRecordInput,
  validateTenantId,
  type DataClassification,
  type RecordTenantUseTermsInput,
  type TenantUseTermsAdmin,
  type TenantUseTermsRecord,
  type UsePurpose,
} from './tenant-use-terms';

// Operator CLI runs offline (no long-lived NestJS LedgerStatusService). Containment is still enforced inside
// PostgreSQL by `ledger_append` (migration 0011).
const CLI_LEDGER_GATE: LedgerGate = { assertOpen: (): void => undefined };

interface TermsRow {
  id: string;
  ledger_event_id: string;
  tenant_id: string;
  agreement_ref: string;
  agreement_version: string;
  effective_from: string;
  effective_until: string | null;
  authorized_purposes: UsePurpose[];
  authorized_classifications: DataClassification[];
  de_identification_authorized: boolean;
  created_by: string;
  created_at: string;
}

interface PgErrorLike {
  code?: string;
  constraint?: string;
  message?: string;
}

function mapPgError(error: unknown): never {
  if (error instanceof TenantUseTermsError) throw error;
  const pg = error as PgErrorLike;
  if (pg?.code === '23505' && pg.constraint === 'tenant_use_terms_once_uq') {
    throw new TenantUseTermsError('conflict', 'Terms for this agreement reference and version already exist.');
  }
  if (pg?.code === '23514') {
    throw new TenantUseTermsError('invalid', `Database check constraint refused the terms (${pg.constraint ?? 'unknown'}).`);
  }
  if (pg?.code === '42501') {
    throw new TenantUseTermsError('forbidden', pg.message ?? 'Database refused the write due to privilege or RLS binding.');
  }
  throw error;
}

/**
 * Operator-only PostgreSQL writer for `tenant_use_terms` (Spec 020 E2).
 *
 * Uses the `telesphoros_app` connection (`DATABASE_URL`), binds `app.current_tenant_id` and `app.current_actor`
 * inside a transaction, inserts the append-only row, and appends its ledger event as the final statement.
 * Never exposed to HTTP controllers or tenant administrators.
 */
export class PgTenantUseTermsAdmin implements TenantUseTermsAdmin {
  constructor(private readonly client: Client) {}

  async record(raw: RecordTenantUseTermsInput): Promise<TenantUseTermsRecord> {
    const input = validateRecordInput(raw);
    const id = newId();
    const ledgerEventId = newId();

    await this.client.query('BEGIN');
    try {
      await this.client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [input.tenantId]);
      await this.client.query(`SELECT set_config('app.current_actor', $1, true)`, [input.by]);

      const inserted = await this.client.query<{ created_at: string }>(
        `INSERT INTO tenant_use_terms (
           id, tenant_id, created_by, ledger_event_id,
           agreement_ref, agreement_version, effective_from, effective_until,
           authorized_purposes, authorized_classifications, de_identification_authorized
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING created_at::text AS created_at`,
        [
          id,
          input.tenantId,
          input.by,
          ledgerEventId,
          input.agreementRef,
          input.agreementVersion,
          input.effectiveFrom,
          input.effectiveUntil,
          [...input.authorizedPurposes],
          [...input.authorizedClassifications],
          input.deIdentificationAuthorized,
        ],
      );

      await appendEvent(CLI_LEDGER_GATE, input.tenantId, this.client, 'tenant_use_terms', id, ledgerEventId);
      await this.client.query('COMMIT');

      return {
        id,
        ledgerEventId,
        tenantId: input.tenantId,
        agreementRef: input.agreementRef,
        agreementVersion: input.agreementVersion,
        effectiveFrom: input.effectiveFrom,
        effectiveUntil: input.effectiveUntil,
        authorizedPurposes: input.authorizedPurposes,
        authorizedClassifications: input.authorizedClassifications,
        deIdentificationAuthorized: input.deIdentificationAuthorized,
        createdBy: input.by,
        createdAt: inserted.rows[0]!.created_at,
      };
    } catch (error) {
      await this.client.query('ROLLBACK').catch(() => undefined);
      mapPgError(error);
    }
  }

  async list(rawTenantId: string): Promise<TenantUseTermsRecord[]> {
    const tenantId = validateTenantId(rawTenantId);
    await this.client.query('BEGIN READ ONLY');
    try {
      await this.client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      const { rows } = await this.client.query<TermsRow>(
        `SELECT id, ledger_event_id, tenant_id, agreement_ref, agreement_version,
                effective_from::text AS effective_from, effective_until::text AS effective_until,
                authorized_purposes, authorized_classifications, de_identification_authorized,
                created_by, created_at::text AS created_at
           FROM tenant_use_terms
          ORDER BY seq ASC`,
      );
      await this.client.query('COMMIT');
      return rows.map((row) => ({
        id: row.id,
        ledgerEventId: row.ledger_event_id,
        tenantId: row.tenant_id,
        agreementRef: row.agreement_ref,
        agreementVersion: row.agreement_version,
        effectiveFrom: row.effective_from,
        effectiveUntil: row.effective_until,
        authorizedPurposes: row.authorized_purposes,
        authorizedClassifications: row.authorized_classifications,
        deIdentificationAuthorized: row.de_identification_authorized,
        createdBy: row.created_by,
        createdAt: row.created_at,
      }));
    } catch (error) {
      await this.client.query('ROLLBACK').catch(() => undefined);
      mapPgError(error);
    }
  }
}
