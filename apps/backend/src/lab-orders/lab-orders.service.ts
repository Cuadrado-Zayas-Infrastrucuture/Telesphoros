import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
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
import { LabOrdersRepository } from './lab-orders.repository';
import {
  TAT_TIER_HOURS,
  type CreateLabOrderInput,
  type CreateLabOrderResponse,
  type IngestionReceiptRecord,
  type LabOrderDto,
  type LabOrderRecord,
  type ListLabOrdersQuery,
} from './lab-orders.schemas';

function toLabOrderDto(record: LabOrderRecord, nowMs = Date.now()): LabOrderDto {
  const startMs = record.submittedAt ? Date.parse(record.submittedAt) : Date.parse(record.createdAt);
  const endMs = record.resultedAt ? Date.parse(record.resultedAt) : nowMs;
  const elapsedHours = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, Math.round(((endMs - startMs) / 3_600_000) * 100) / 100) : null;
  return {
    ...record,
    slaTargetHours: TAT_TIER_HOURS[record.tatTier],
    elapsedHours,
    synthetic: true,
    clinicalUse: 'not-approved',
    actionable: false,
  };
}

@Injectable()
export class LabOrdersService {
  constructor(
    private readonly repository: LabOrdersRepository,
    private readonly patients: PatientsRepository,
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

    if (input.channel === 'fhir-r4') {
      const fhirBundle = buildFhirPgxOrderBundle(adapterRequest);
      const outboundPayloadSha256 = sha256Hex(JSON.stringify(fhirBundle));
      const stored = await this.repository.createOrder({
        id,
        tenantId,
        patientId: input.patientId,
        createdBy: actor,
        orderNumber,
        fillerOrderNumber: null,
        channel: 'fhir-r4',
        status: 'submitted',
        panelCode: input.panelCode,
        panelDisplay: input.panelDisplay,
        targetGenes: [...input.targetGenes],
        specimenType: input.specimenType,
        priority: input.priority,
        tatTier: input.tatTier,
        consentRecordId: input.consentRecordId,
        assayManifestId: input.assayManifestId ?? null,
        outboundPayloadSha256,
        submittedAt: now,
        resultedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      return {
        order: toLabOrderDto(stored),
        outboundPayload: { channel: 'fhir-r4', sha256: outboundPayloadSha256, fhirBundle },
      };
    }

    const hl7Message = buildHl7OmlO21(adapterRequest);
    const outboundPayloadSha256 = sha256Hex(hl7Message);
    const stored = await this.repository.createOrder({
      id,
      tenantId,
      patientId: input.patientId,
      createdBy: actor,
      orderNumber,
      fillerOrderNumber: null,
      channel: 'hl7-v2',
      status: 'submitted',
      panelCode: input.panelCode,
      panelDisplay: input.panelDisplay,
      targetGenes: [...input.targetGenes],
      specimenType: input.specimenType,
      priority: input.priority,
      tatTier: input.tatTier,
      consentRecordId: input.consentRecordId,
      assayManifestId: input.assayManifestId ?? null,
      outboundPayloadSha256,
      submittedAt: now,
      resultedAt: null,
      createdAt: now,
      updatedAt: now,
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

    const receipt = await this.repository.createReceipt({
      id: crypto.randomUUID(),
      tenantId,
      orderId: matchedOrder?.id ?? null,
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

    // Fail-closed invariant: only advance an order to `resulted` when deterministic ingestion is `ready`.
    if (matchedOrder && parsed.status === 'ready') {
      await this.repository.markOrderResulted(tenantId, matchedOrder.id, parsed.provenance.fillerOrderNumber, receivedAt);
    }

    return receipt;
  }
}
