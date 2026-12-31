import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { type DrugList, type EhrConfirm, type EhrImport, type EhrSource } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import { ENV, type Env } from '../config/env';
import { Database } from '../db/database';
import { toLedgerError } from '../ledger/ledger-types';
import { PatientDemographicsService } from '../patient-demographics/patient-demographics.service';
import { CURRENT_KEY_VERSION, IdentifierDigest } from '../patient-identity/identifier-digest';
import { LedgerRecordsRepository } from '../storage/ledger-records.repository';
import { insertPatient } from '../storage/postgres/patients.repository';
import { insertDemographics } from '../storage/postgres/patient-demographics.repository';
import { insertMedication } from '../storage/postgres/patient-medications.repository';
import { MEDICATION_DRUG_LIST } from './patient-medications.service';

const system = 'ehr-r4';
const conflict = () => AppException.conflict('The chart or source changed. Check identity and medications again.');
type LinkRow = { id: string; patient_id: string };

@Injectable()
export class EhrIntakeService {
  private readonly digest: IdentifierDigest;
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(MEDICATION_DRUG_LIST) private readonly list: DrugList | null,
    private readonly demographics: PatientDemographicsService,
    @Optional() private readonly db: Database,
    @Optional() private readonly ledger: LedgerRecordsRepository,
  ) {
    this.digest = new IdentifierDigest(env.IDENTIFIER_DIGEST_KEY);
  }

  private store() {
    if (!this.db || !this.ledger || (this.env.NODE_ENV === 'production' && this.env.SYNTHETIC_ASSESSMENT !== 'enabled'))
      throw AppException.unavailable('Synthetic intake is unavailable.');
    return this.db;
  }
  private async transaction<T>(p: Principal, work: (client: PoolClient) => Promise<T>) {
    try {
      return await this.store().withTenant(p.tenantId, work, { actor: p.sub });
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') throw conflict();
      throw toLedgerError(error);
    }
  }
  private async link(client: PoolClient, tenant: string, digest: Buffer) {
    const result = await client.query<LinkRow>(`SELECT id,patient_id FROM patient_identifiers WHERE tenant_id=$1 AND system=$2 AND value_digest=$3 AND status='active' FOR SHARE`, [
      tenant,
      system,
      digest,
    ]);
    return result.rows[0];
  }
  lookup(p: Principal, source: EhrSource) {
    const digest = this.digest.resource(p.tenantId, source.endpoint, 'Patient', source.patient);
    return this.transaction(p, async (client) => ({ patientId: (await this.link(client, p.tenantId, digest))?.patient_id ?? null }));
  }

  // Serialize chart writes and use the same lock as the demographic version trigger.
  // A separate statement after each lock observes changes committed while waiting.
  private async checkChart(client: PoolClient, tenant: string, patient: string, version: number) {
    const params = [tenant, patient];
    const locked = await client.query('SELECT id FROM patients WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE', params);
    if (!locked.rowCount) throw conflict();
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('patient-demographics:' || $1::text || ':' || $2::text,0))`, params);
    const current = await client.query<{ version: number }>(
      `SELECT d.version FROM patient_demographics d JOIN patient_field_keys k ON k.tenant_id=d.tenant_id AND k.patient_id=d.patient_id
 WHERE d.tenant_id=$1 AND d.patient_id=$2 AND patient_merged_into($1,d.patient_id) IS NULL ORDER BY d.version DESC LIMIT 1`,
      params,
    );
    if (current.rows[0]?.version !== version) throw conflict();
  }

  async confirm(p: Principal, { source, target, identity }: EhrConfirm) {
    this.store();
    const tenant = p.tenantId;
    const digest = this.digest.resource(tenant, source.endpoint, 'Patient', source.patient);
    const patientId = 'patientId' in target ? target.patientId : randomUUID();
    const version = 'version' in target ? target.version : 1;
    // Key operations stay outside the transaction. The write rechecks the version under lock.
    if ('patientId' in target) {
      const current = await this.demographics.read(p, patientId);
      if (
        !current.current ||
        current.version !== version ||
        current.givenName !== identity.givenName ||
        current.familyName !== identity.familyName ||
        current.dateOfBirth !== identity.dateOfBirth
      )
        throw conflict();
    }
    const first = 'label' in target ? await this.demographics.prepareFirst(tenant, patientId, { ...identity, sex: null, ethnicity: null }) : null;
    return this.transaction(p, async (client) => {
      if ('label' in target && first) {
        const now = new Date().toISOString();
        await insertPatient(client, { id: patientId, tenantId: tenant, createdBy: p.sub, label: target.label, createdAt: now, updatedAt: now });
      } else await this.checkChart(client, tenant, patientId, version);
      const prior = await this.link(client, tenant, digest);
      if (prior && prior.patient_id !== patientId) throw conflict();
      const linkId = prior?.id ?? randomUUID();
      if (!prior) {
        await client.query(`INSERT INTO patient_identifiers(id,tenant_id,patient_id,system,value_digest,key_version,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [
          linkId,
          tenant,
          patientId,
          system,
          digest,
          CURRENT_KEY_VERSION,
          p.sub,
        ]);
      }
      if (first) await insertDemographics(client, this.ledger, tenant, p.sub, first);
      return { patientId, linkId, version };
    });
  }

  async importOrders(p: Principal, input: EhrImport) {
    const { patientId, source, version, linkId, requestId, listVersion, orders, exportedAt } = input;
    const tenant = p.tenantId;
    if (this.env.MEDICATION_WRITES !== 'enabled' || !this.list) throw AppException.unavailable('Medication recording is paused.');
    const list = this.list;
    if (listVersion !== list.version) throw conflict();
    const patientDigest = this.digest.resource(tenant, source.endpoint, 'Patient', source.patient);
    const items = orders.map((order) => {
      const drug = list.entries.find((entry) => entry.rxcui === order.rxcui);
      if (!drug || [order.name, order.display].some((label) => label && ![drug.name.toLowerCase(), drug.displayName.toLowerCase()].includes(label.toLowerCase()))) throw conflict();
      const orderDigest = this.digest.resource(tenant, source.endpoint, 'MedicationRequest', order.id);
      return { drug, orderDigest };
    });
    const hash = createHash('sha256')
      .update(JSON.stringify([patientId, linkId, version, listVersion, exportedAt, items.map(({ drug, orderDigest }) => [orderDigest.toString('hex'), drug.rxcui])]))
      .digest('hex');
    return this.transaction(p, async (client) => {
      await this.checkChart(client, tenant, patientId, version);
      const mapping = await this.link(client, tenant, patientDigest);
      if (mapping?.id !== linkId || mapping.patient_id !== patientId) throw conflict();
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('ehr-batch:'||$1::text||':'||$2::text,0))`, [tenant, requestId]);
      const prior = await client.query<{ creation_request_hash: string }>(
        `SELECT creation_request_hash FROM patient_medications
 WHERE tenant_id=$1 AND created_by=$2 AND ehr_batch_id=$3`,
        [tenant, p.sub, requestId],
      );
      if (prior.rows.length) {
        if (prior.rows.length !== items.length || prior.rows.some((row) => row.creation_request_hash !== hash)) throw conflict();
        return { added: items.length, replayed: true };
      }
      const duplicates = await client.query(
        `WITH current_items AS (
 SELECT DISTINCT ON(entry_id) drug_rxcui FROM patient_medications WHERE tenant_id=$1 AND patient_id=$2 ORDER BY entry_id,version DESC)
 SELECT 1 FROM current_items WHERE drug_rxcui=ANY($3::text[]) LIMIT 1`,
        [tenant, patientId, items.map((i) => i.drug.rxcui)],
      );
      if (duplicates.rowCount) throw conflict();
      for (const { drug, orderDigest } of items) {
        await insertMedication(
          client,
          this.ledger,
          tenant,
          p.sub,
          {
            id: randomUUID(),
            entryId: randomUUID(),
            patientId,
            name: drug.name,
            requestHash: hash,
            input: { requestId: randomUUID(), rxcui: drug.rxcui, listVersion, status: 'active', source: 'clinician-entered', startMonth: null, stopMonth: null },
          },
          { linkId, orderDigest, requestId, exportedAt, version },
        );
      }
      return { added: items.length, replayed: false };
    });
  }
}
