import crypto from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import {
  bindIngestionResultToAssayManifest,
  buildFhirPgxOrderBundle,
  buildHl7OmlO21,
  parseFhirPgxDiagnosticReport,
  parseHl7OruR01,
  sha256Hex,
  type PgxCanonicalIngestionResult,
  type PgxCanonicalIngestionResultV11,
  type PgxLabOrderRequest,
} from '@telesphoros/fhir-utils';
import { AppException } from '../common/app-exception';
import { ReportsService } from '../reports/reports.service';
import { PatientsRepository } from '../storage/patients.repository';
import { followEarlierResults } from './later-results';
import { LabOrdersRepository, type TatSweepResult } from './lab-orders.repository';
import {
  type CreateLabOrderInput,
  type CreateLabOrderResponse,
  type IngestAssayBindingOptions,
  type IngestionReceiptRecord,
  type LabOrderDto,
  type LabOrderRecord,
  type ListLabOrdersQuery,
  type OpenLabOrdersMeta,
} from './lab-orders.schemas';
import { turnaroundOf } from './turnaround';

function toLabOrderDto(record: LabOrderRecord, nowMs = Date.now()): LabOrderDto {
  const { slaTargetHours, elapsedHours, slaStatus } = turnaroundOf(record, nowMs);
  const slaRemainingHours = elapsedHours !== null ? Math.round((slaTargetHours - elapsedHours) * 100) / 100 : null;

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

/** The order sends the patient's id; the laboratory returns it as HL7 PID-3, or as a FHIR identifier or `Patient` reference. */
function isOrderPatient(patientReference: string, patientId: string): boolean {
  const reference = patientReference.toLowerCase();
  const id = patientId.toLowerCase();
  return [id, `patient/${id}`, `urn:uuid:${id}`].includes(reference) || reference.endsWith(`/patient/${id}`);
}

/** Holds a result for another patient than the order's, and keeps none of that patient's data on this order. */
function holdForOtherPatient(parsed: PgxCanonicalIngestionResult): PgxCanonicalIngestionResult {
  return {
    ...parsed,
    status: 'held',
    // The only reason kept: the parser's own messages can quote the other patient's genotype.
    holdReasons: [{ code: 'malformed-payload', message: 'The result names another patient than the order does. No result was stored.', path: 'patientReference' }],
    patientReference: null,
    assay: { provided: false, method: null, referenceAssembly: null, nomenclatureVersion: null, limitations: [] },
    findings: [],
    auditAttachments: [],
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
    @Optional() private readonly reportsService?: ReportsService,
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

  /** `meta` is present only for `open`: a call without the parameters of spec 066 answers as it always did. One clock reading serves the whole answer. */
  async listOrders(tenantId: string, query: ListLabOrdersQuery, actorId?: string, nowMs = Date.now()): Promise<{ data: LabOrderDto[]; meta?: OpenLabOrdersMeta }> {
    if (query.mine && !actorId) throw new Error('listOrders: mine needs the caller');
    const filter = { patientId: query.patientId, createdBy: query.mine ? actorId : undefined, limit: query.limit, offset: query.offset ?? 0 };
    if (query.open) {
      const { orders, counts } = await this.repository.listOpenOrders(tenantId, filter, nowMs);
      const total = counts.attention + counts.lateOrAtRisk + counts.onTrack + counts.notSubmitted;
      return { data: orders.map((r) => toLabOrderDto(r, nowMs)), meta: { total, limit: filter.limit, offset: filter.offset, counts } };
    }
    const rows = await this.repository.listOrders(tenantId, { ...filter, status: query.status });
    return { data: rows.map((r) => toLabOrderDto(r, nowMs)) };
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

  async ingestFhir(tenantId: string, actor: string, payload: string | Record<string, unknown>, options: IngestAssayBindingOptions = {}): Promise<IngestionReceiptRecord> {
    const receivedAt = new Date().toISOString();
    const parsed = parseFhirPgxDiagnosticReport(payload, { receivedAt, synthetic: true });
    return this.recordIngestion(tenantId, actor, parsed, receivedAt, options);
  }

  async ingestHl7(tenantId: string, actor: string, rawMessage: string, options: IngestAssayBindingOptions = {}): Promise<IngestionReceiptRecord> {
    const receivedAt = new Date().toISOString();
    const parsed = parseHl7OruR01(rawMessage, { receivedAt, synthetic: true });
    return this.recordIngestion(tenantId, actor, parsed, receivedAt, options);
  }

  private async recordIngestion(
    tenantId: string,
    actor: string,
    parsed: PgxCanonicalIngestionResult,
    receivedAt: string,
    options: IngestAssayBindingOptions = {},
  ): Promise<IngestionReceiptRecord> {
    const matchedOrder = parsed.provenance.placerOrderNumber ? await this.repository.findOrderByNumber(tenantId, parsed.provenance.placerOrderNumber) : null;

    // Reject unlinked/orphan receipts before writing so clinical reports never accept unmatched lab results.
    if (!matchedOrder) {
      throw AppException.conflictBecause('unlinked-lab-order', 'Incoming PGx lab result could not be matched to an active lab order in this organization.');
    }

    const isOtherPatient = parsed.patientReference !== null && !isOrderPatient(parsed.patientReference, matchedOrder.patientId);
    let canonical: PgxCanonicalIngestionResult | PgxCanonicalIngestionResultV11 = isOtherPatient ? holdForOtherPatient(parsed) : parsed;
    if (options.assayManifest && !isOtherPatient) {
      const bound = bindIngestionResultToAssayManifest(parsed, options.assayManifest, {
        ...(options.biogeographicalGroup ? { biogeographicalGroup: options.biogeographicalGroup } : {}),
        ...(options.failedLociByGene ? { failedLociByGene: options.failedLociByGene } : {}),
        ...(options.cnvRegionCountsByGene ? { cnvRegionCountsByGene: options.cnvRegionCountsByGene } : {}),
      });
      if (matchedOrder.assayManifestId && matchedOrder.assayManifestId !== options.assayManifest.manifestId) {
        canonical = {
          ...bound,
          status: 'held',
          holdReasons: [
            ...bound.holdReasons,
            {
              code: 'assay-manifest-mismatch',
              message: `Order ${matchedOrder.orderNumber} pins assayManifestId ${matchedOrder.assayManifestId}, but received ${options.assayManifest.manifestId}.`,
              path: 'assay.manifestId',
            },
          ],
        };
      } else {
        canonical = bound;
      }
    }

    const recorded = await this.repository.recordReceipt(tenantId, matchedOrder.id, (order, receipts) => {
      const followed = followEarlierResults(canonical, order, receipts);
      if (followed.original) return followed.original;
      const { result } = followed;
      return {
        id: crypto.randomUUID(),
        tenantId,
        orderId: order.id,
        createdBy: actor,
        channel: result.channel,
        status: result.status,
        rawPayloadSha256: result.provenance.rawPayloadSha256,
        rawPayloadBytes: result.provenance.rawPayloadBytes,
        sourceReportId: result.provenance.sourceReportId,
        placerOrderNumber: result.provenance.placerOrderNumber,
        fillerOrderNumber: result.provenance.fillerOrderNumber,
        holdReasons: result.holdReasons,
        canonicalResult: result,
        auditAttachments: result.auditAttachments,
        receivedAt,
      };
    });
    if (!recorded) throw AppException.notFound('Lab order not found.');
    const { order, receipt, isNew } = recorded;

    // Fail-closed invariant: only a `ready` receipt advances an order to `resulted` and links an unverified structured report. An identical
    // resend changes nothing, unless the first attempt stored its receipt and then failed before this step: then the resend completes it.
    const isComplete = order.status === 'resulted' && order.linkedReportId !== null;
    const isClosed = order.status === 'cancelled' || order.status === 'failed';
    if (receipt.status === 'ready' && (isNew || !isComplete) && !isClosed) {
      const canonicalBytes = Buffer.from(JSON.stringify(receipt.canonicalResult), 'utf8');
      let linkedReportId: string | null = order.linkedReportId;
      if (!linkedReportId && this.reportsService) {
        const createdReport = await this.reportsService.create(
          { sub: actor, tenantId, roles: ['clinician'] },
          {
            patientId: order.patientId,
            type: 'structured',
            filename: safeReportFilename(order.orderNumber),
            sizeBytes: Math.max(1, Math.min(10_485_760, canonicalBytes.length)),
            requestId: deterministicUuid(`${order.id}:${receipt.rawPayloadSha256}`),
          },
        );
        linkedReportId = createdReport.id;
      }
      await this.repository.markOrderResulted(tenantId, order.id, receipt.fillerOrderNumber, receipt.receivedAt, linkedReportId);
    }

    return receipt;
  }
}
