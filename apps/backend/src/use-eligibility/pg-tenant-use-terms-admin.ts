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
 * Writes over the `telesphoros_app` connection (`DATABASE_URL`), under row-level security like the API: inside one transaction it binds the
 * organization and the operator, inserts the append-only row, and appends its ledger event as the final statement.
 * The application login cannot vouch for an organization on its own (DATA-01), so the OPERATOR connection (`DATABASE_MIGRATOR_URL`) makes the
 * capability first. Never exposed to HTTP controllers or tenant administrators.
 */
export class PgTenantUseTermsAdmin implements TenantUseTermsAdmin {
  constructor(
    private readonly client: Client,
    private readonly operator: Client,
  ) {}

  /**
   * A capability for this organization, made by the database for the operator: random, 60 s, stored only as a hash. It is committed before the application
   * connection uses it. The database makes one only for a registered, active organization.
   */
  private async capabilityFor(tenantId: string, by: string): Promise<string> {
    await this.operator.query('BEGIN');
    try {
      await this.operator.query('SET LOCAL ROLE telesphoros_jobs'); // one of the three owner roles that may make one; the migrator may act as it
      await this.operator.query('SELECT public.tenant_capability_bind_internal($1, $2)', [tenantId, by]);
      const { rows } = await this.operator.query<{ token: string }>(`SELECT current_setting('app.capability') AS token`);
      await this.operator.query('COMMIT');
      return rows[0]!.token;
    } catch (error) {
      await this.operator.query('ROLLBACK').catch(() => undefined);
      if ((error as PgErrorLike)?.message === 'tenant-inactive') throw new TenantUseTermsError('invalid', 'This organization is not registered, or is not active.');
      throw error;
    }
  }

  private async bind(tenantId: string, by: string, capability: string): Promise<void> {
    await this.client.query(`SELECT set_config('app.current_tenant_id', $1, true), set_config('app.current_actor', $2, true), set_config('app.capability', $3, true)`, [
      tenantId,
      by,
      capability,
    ]);
  }

  async record(raw: RecordTenantUseTermsInput): Promise<TenantUseTermsRecord> {
    const input = validateRecordInput(raw);
    const id = newId();
    const ledgerEventId = newId();

    const capability = await this.capabilityFor(input.tenantId, input.by);

    await this.client.query('BEGIN');
    try {
      await this.bind(input.tenantId, input.by, capability);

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
    const capability = await this.capabilityFor(tenantId, 'use-terms-operator');
    await this.client.query('BEGIN READ ONLY');
    try {
      await this.bind(tenantId, 'use-terms-operator', capability);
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
