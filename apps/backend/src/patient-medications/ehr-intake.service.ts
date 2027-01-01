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
  // Use the latest approved decision, including an intervening unmerge, as in patient_alias_edges.
  private async merge(client: PoolClient, tenant: string, patient: string) {
    const { rows } = await client.query<{ id: string; kind: string; target_patient_id: string }>(
      `SELECT d.id, p.kind, p.target_patient_id FROM patient_merge_decisions d
         JOIN patient_merge_proposals p ON p.tenant_id=d.tenant_id AND p.id=d.proposal_id
        WHERE d.tenant_id=$1 AND p.source_patient_id=$2 AND d.decision='approved'
        ORDER BY d.seq DESC LIMIT 1`,
      [tenant, patient],
    );
    return rows[0]?.kind === 'merge' ? rows[0] : undefined;
  }
  lookup(p: Principal, source: EhrSource) {
    const digest = this.digest.resource(p.tenantId, source.endpoint, 'Patient', source.patient);
    return this.transaction(p, async (client) => {
      const link = await this.link(client, p.tenantId, digest);
      if (!link) return { patientId: null };
      const merge = await this.merge(client, p.tenantId, link.patient_id);
      return merge ? { patientId: link.patient_id, mergedInto: merge.target_patient_id, linkId: link.id, mergeDecisionId: merge.id } : { patientId: link.patient_id };
    });
  }

  // Serialize chart writes and use the same lock as the demographic version trigger.
  // A separate statement after each lock observes changes committed while waiting.
  private async checkChart(client: PoolClient, tenant: string, patient: string, version: number, mergedInto: string | null = null) {
    const params = [tenant, patient];
    // Match insertMergeDecision so a reviewed alias cannot change between validation and commit.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`merge-decision-source:${tenant}:${patient}`]);
    // Block deletion but allow the deferred merge guard to take FOR SHARE while holding the ledger.
    const locked = await client.query('SELECT id FROM patients WHERE tenant_id=$1 AND id=$2 AND deleted_at IS NULL FOR SHARE', params);
    if (!locked.rowCount) throw conflict();
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended('patient-demographics:' || $1::text || ':' || $2::text,0))`, params);
    const current = await client.query<{ version: number }>(
      `SELECT d.version FROM patient_demographics d JOIN patient_field_keys k ON k.tenant_id=d.tenant_id AND k.patient_id=d.patient_id
 WHERE d.tenant_id=$1 AND d.patient_id=$2 AND patient_merged_into($1,d.patient_id) IS NOT DISTINCT FROM $3::uuid ORDER BY d.version DESC LIMIT 1`,
      [...params, mergedInto],
    );
    if (current.rows[0]?.version !== version) throw conflict();
  }

  async confirm(p: Principal, { source, target, identity }: EhrConfirm) {
    this.store();
    const tenant = p.tenantId;
    const digest = this.digest.resource(tenant, source.endpoint, 'Patient', source.patient);
    const patientId = 'patientId' in target ? target.patientId : randomUUID();
    const version = 'version' in target ? target.version : 1;
    const replace = 'patientId' in target ? target.replace : undefined;
    const charts =
      'patientId' in target
        ? [{ patientId, version, mergedInto: null }, ...(replace ? [{ patientId: replace.patientId, version: replace.version, mergedInto: patientId }] : [])]
        : [];
    // Key operations stay outside the transaction. The write rechecks the version under lock.
    for (const chart of charts) {
      const current = await this.demographics.read(p, chart.patientId);
      if (
        !current.current ||
        current.version !== chart.version ||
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
      }
      // Lock the two charts in a stable order, even for a stale or reversed request.
      for (const chart of charts.sort((a, b) => a.patientId.localeCompare(b.patientId))) {
        await this.checkChart(client, tenant, chart.patientId, chart.version, chart.mergedInto);
      }
      const prior = await this.link(client, tenant, digest);
      if (replace) {
        if (prior?.id !== replace.linkId || prior.patient_id !== replace.patientId) throw conflict();
        const merge = await this.merge(client, tenant, prior.patient_id);
        if (merge?.id !== replace.mergeDecisionId || merge.target_patient_id !== patientId) throw conflict();
        const withdrawn = await client.query(
          `UPDATE patient_identifiers SET status='withdrawn', withdrawn_by=$4, withdrawn_at=now()
            WHERE tenant_id=$1 AND patient_id=$2 AND id=$3 AND status='active'`,
          [tenant, prior.patient_id, prior.id, p.sub],
        );
        if (withdrawn.rowCount !== 1) throw conflict();
      } else if (prior && prior.patient_id !== patientId) throw conflict();
      const linkId = prior && !replace ? prior.id : randomUUID();
      if (!prior || replace) {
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
      const inserted: string[] = [];
      for (const { drug, orderDigest } of items) {
        const row = await insertMedication(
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
        inserted.push(row.id);
      }
      // Each append holds the tenant ledger lock through commit. A fresh statement sees
      // merges and medication changes that committed while this batch was waiting.
      const conflicts = await client.query(
        `WITH current_items AS (
           SELECT DISTINCT ON (entry_id) id, drug_rxcui FROM patient_medications
            WHERE tenant_id=$1 AND patient_id IN (SELECT patient_group_ids($1,$2))
            ORDER BY entry_id, version DESC
         )
         SELECT 1 WHERE patient_merged_into($1,$2) IS NOT NULL OR EXISTS (
           SELECT 1 FROM current_items WHERE drug_rxcui=ANY($3::text[]) AND id <> ALL($4::uuid[])
         )`,
        [tenant, patientId, items.map((i) => i.drug.rxcui), inserted],
      );
      if (conflicts.rowCount) throw conflict();
      return { added: items.length, replayed: false };
    });
  }
}
