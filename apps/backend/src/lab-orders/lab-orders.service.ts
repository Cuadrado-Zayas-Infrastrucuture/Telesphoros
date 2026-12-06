import crypto from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import {
  buildFhirPgxOrderBundle,
  buildHl7OmlO21,
  parseFhirPgxDiagnosticReport,
  parseHl7OruR01,
  sha256Hex,
  type PgxCanonicalIngestionResult,
  type PgxLabOrderRequest,
} from '@telesphoros/fhir-utils';
import { AppException } from '../common/app-exception';
import { PatientsRepository } from '../storage/patients.repository';
import { ReportsRepository } from '../storage/reports.repository';
import { LabOrdersRepository, type TatSweepResult } from './lab-orders.repository';
import {
  TAT_TIER_HOURS,
  type CreateLabOrderInput,
  type CreateLabOrderResponse,
  type IngestionReceiptRecord,
  type LabOrderDto,
  type LabOrderRecord,
  type LabOrderSlaStatus,
  type ListLabOrdersQuery,
} from './lab-orders.schemas';

function toLabOrderDto(record: LabOrderRecord, nowMs = Date.now()): LabOrderDto {
  const slaTargetHours = TAT_TIER_HOURS[record.tatTier];
  const startMs = record.submittedAt ? Date.parse(record.submittedAt) : Date.parse(record.createdAt);
  const endMs = record.resultedAt ? Date.parse(record.resultedAt) : nowMs;
  const elapsedHours = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, Math.round(((endMs - startMs) / 3_600_000) * 100) / 100) : null;
  const slaRemainingHours = elapsedHours !== null ? Math.round((slaTargetHours - elapsedHours) * 100) / 100 : null;

  let slaStatus: LabOrderSlaStatus;
  if (record.status === 'resulted') {
    slaStatus = 'met';
  } else if (record.status === 'cancelled' || record.status === 'failed') {
    slaStatus = 'closed';
  } else if (record.tatBreachedAt !== null || (elapsedHours !== null && elapsedHours >= slaTargetHours)) {
    slaStatus = 'breached';
  } else if (elapsedHours !== null && elapsedHours >= slaTargetHours * 0.75) {
    slaStatus = 'at-risk';
  } else {
    slaStatus = 'on-track';
  }

  return {
    ...record,
    slaTargetHours,
    elapsedHours,
    slaRemainingHours,
    slaStatus,
    synthetic: true,
    clinicalUse: 'not-approved',
    actionable: false,
  };
}

function safeReportFilename(orderNumber: string): string {
  const sanitized = orderNumber.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 90);
  return `${sanitized || 'lab-order'}.json`;
}

function deterministicUuid(seed: string): string {
  const chars = sha256Hex(seed).slice(0, 32).split('');
  chars[12] = '4';
  chars[16] = ['8', '9', 'a', 'b'][Number.parseInt(chars[16]!, 16) % 4]!;
  const h = chars.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

@Injectable()
export class LabOrdersService {
  constructor(
    private readonly repository: LabOrdersRepository,
    private readonly patients: PatientsRepository,
    @Optional() private readonly reports?: ReportsRepository,
  ) {}

  async createOrder(tenantId: string, actor: string, input: CreateLabOrderInput): Promise<CreateLabOrderResponse> {
    const patient = await this.patients.findById(tenantId, input.patientId);
    if (!patient) {
      throw AppException.notFound('Patient not found.');
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const orderNumber = input.orderNumber ?? `ORD-${id.slice(0, 12).toUpperCase()}`;

    const adapterRequest: PgxLabOrderRequest = {
      orderId: orderNumber,
      tenantId,
      patientRef: input.patientId,
      practitionerRef: actor,
      ...(input.practitionerNpi ? { practitionerNpi: input.practitionerNpi } : {}),
      orderingOrganization: input.orderingOrganization,
      panelCode: input.panelCode,
      panelDisplay: input.panelDisplay,
      targetGenes: input.targetGenes,
      specimenType: input.specimenType,
      priority: input.priority,
      tatTier: input.tatTier,
      consentRecordId: input.consentRecordId,
      authoredOn: now,
      ...(input.callbackEndpointId ? { callbackEndpointId: input.callbackEndpointId } : {}),
      synthetic: true,
      clinicalUse: 'not-approved',
    };

    const baseRecord: Omit<LabOrderRecord, 'channel' | 'outboundPayloadSha256'> = {
      id,
      tenantId,
      patientId: input.patientId,
      createdBy: actor,
      orderNumber,
      fillerOrderNumber: null,
      status: 'submitted',
      panelCode: input.panelCode,
      panelDisplay: input.panelDisplay,
      targetGenes: [...input.targetGenes],
      specimenType: input.specimenType,
      priority: input.priority,
      tatTier: input.tatTier,
      consentRecordId: input.consentRecordId,
      assayManifestId: input.assayManifestId ?? null,
      linkedReportId: null,
      tatBreachedAt: null,
      submittedAt: now,
      resultedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    if (input.channel === 'fhir-r4') {
      const fhirBundle = buildFhirPgxOrderBundle(adapterRequest);
      const outboundPayloadSha256 = sha256Hex(JSON.stringify(fhirBundle));
      const stored = await this.repository.createOrder({
        ...baseRecord,
        channel: 'fhir-r4',
        outboundPayloadSha256,
      });
      return {
        order: toLabOrderDto(stored),
        outboundPayload: { channel: 'fhir-r4', sha256: outboundPayloadSha256, fhirBundle },
      };
    }

    const hl7Message = buildHl7OmlO21(adapterRequest);
    const outboundPayloadSha256 = sha256Hex(hl7Message);
    const stored = await this.repository.createOrder({
      ...baseRecord,
      channel: 'hl7-v2',
      outboundPayloadSha256,
    });
    return {
      order: toLabOrderDto(stored),
      outboundPayload: { channel: 'hl7-v2', sha256: outboundPayloadSha256, hl7Message },
    };
  }

  async listOrders(tenantId: string, query: ListLabOrdersQuery): Promise<{ data: LabOrderDto[] }> {
    const rows = await this.repository.listOrders(tenantId, query);
    return { data: rows.map((r) => toLabOrderDto(r)) };
  }

  async getOrder(tenantId: string, orderId: string): Promise<{ order: LabOrderDto; receipts: IngestionReceiptRecord[] }> {
    const order = await this.repository.findOrderById(tenantId, orderId);
    if (!order) {
      throw AppException.notFound('Lab order not found.');
    }
    const receipts = await this.repository.listReceiptsForOrder(tenantId, orderId);
    return { order: toLabOrderDto(order), receipts };
  }

  async sweepTatBreaches(tenantId: string, nowIso = new Date().toISOString()): Promise<TatSweepResult> {
    return this.repository.sweepTatBreaches(tenantId, nowIso);
  }

  async ingestFhir(tenantId: string, actor: string, payload: string | Record<string, unknown>): Promise<IngestionReceiptRecord> {
    const receivedAt = new Date().toISOString();
    const parsed = parseFhirPgxDiagnosticReport(payload, { receivedAt, synthetic: true });
    return this.recordIngestion(tenantId, actor, parsed, receivedAt);
  }

  async ingestHl7(tenantId: string, actor: string, rawMessage: string): Promise<IngestionReceiptRecord> {
    const receivedAt = new Date().toISOString();
    const parsed = parseHl7OruR01(rawMessage, { receivedAt, synthetic: true });
    return this.recordIngestion(tenantId, actor, parsed, receivedAt);
  }

  private async recordIngestion(tenantId: string, actor: string, parsed: PgxCanonicalIngestionResult, receivedAt: string): Promise<IngestionReceiptRecord> {
    const matchedOrder = parsed.provenance.placerOrderNumber ? await this.repository.findOrderByNumber(tenantId, parsed.provenance.placerOrderNumber) : null;

    // Reject unlinked/orphan receipts before writing so clinical reports never accept unmatched lab results.
    if (!matchedOrder) {
      throw AppException.conflictBecause('unlinked-lab-order', 'Incoming PGx lab result could not be matched to an active lab order in this organization.');
    }

    const receipt = await this.repository.createReceipt({
      id: crypto.randomUUID(),
      tenantId,
      orderId: matchedOrder.id,
      createdBy: actor,
      channel: parsed.channel,
      status: parsed.status,
      rawPayloadSha256: parsed.provenance.rawPayloadSha256,
      rawPayloadBytes: parsed.provenance.rawPayloadBytes,
      sourceReportId: parsed.provenance.sourceReportId,
      placerOrderNumber: parsed.provenance.placerOrderNumber,
      fillerOrderNumber: parsed.provenance.fillerOrderNumber,
      holdReasons: parsed.holdReasons,
      canonicalResult: parsed,
      auditAttachments: parsed.auditAttachments,
      receivedAt,
    });

    // Fail-closed invariant: only advance an order to `resulted` and register an unverified structured report link when ingestion is `ready`.
    if (parsed.status === 'ready') {
      let linkedReportId: string | null = matchedOrder.linkedReportId;
      if (!linkedReportId && this.reports) {
        const createdReport = await this.reports.insertOrReplay({
          id: crypto.randomUUID(),
          tenantId,
          createdBy: actor,
          patientId: matchedOrder.patientId,
          type: 'structured',
          filename: safeReportFilename(matchedOrder.orderNumber),
          sizeBytes: Math.max(1, Math.min(10_485_760, parsed.provenance.rawPayloadBytes)),
          status: 'received',
          creationRequestId: deterministicUuid(`${matchedOrder.id}:${parsed.provenance.rawPayloadSha256}`),
          creationRequestHash: parsed.provenance.rawPayloadSha256,
          contentType: null,
          sha256: null,
          storageKey: null,
          uploadedAt: null,
          objectVersion: null,
          uploadRequestedBy: null,
          uploadedBy: null,
          createdAt: receivedAt,
          updatedAt: receivedAt,
        });
        linkedReportId = createdReport.id;
      }

      await this.repository.markOrderResulted(tenantId, matchedOrder.id, parsed.provenance.fillerOrderNumber, receivedAt, linkedReportId);
    }

    return receipt;
  }
}
