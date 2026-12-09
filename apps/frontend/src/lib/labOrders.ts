import { z } from 'zod';
import { NotSignedInError, SessionEndedError } from '@/auth/AuthProvider';
import { SubmitError, type ApiFetch } from '@/lib/api';

export const ALLOWLISTED_PGX_GENE_SYMBOLS = [
  'CYP2C19',
  'CYP2D6',
  'CYP2C9',
  'CYP3A5',
  'CYP4F2',
  'SLCO1B1',
  'VKORC1',
  'TPMT',
  'NUDT15',
  'DPYD',
  'UGT1A1',
  'HLA-A',
  'HLA-B',
  'G6PD',
  'IFNL3',
  'MT-RNR1',
  'RYR1',
  'CACNA1S',
] as const;

export type AllowlistedPgxGene = (typeof ALLOWLISTED_PGX_GENE_SYMBOLS)[number];

export interface SyntheticPanelPreset {
  id: string;
  label: string;
  panelCode: string;
  panelDisplay: string;
  genes: readonly AllowlistedPgxGene[];
}

export const SYNTHETIC_PANEL_PRESETS: readonly SyntheticPanelPreset[] = [
  {
    id: 'cardio',
    label: 'Cardiology / Antiplatelet',
    panelCode: 'SYN-CARDIO-PGX',
    panelDisplay: 'Synthetic Cardiology PGx Panel',
    genes: ['CYP2C19', 'CYP2C9', 'SLCO1B1', 'VKORC1'],
  },
  {
    id: 'psych',
    label: 'Psychiatry PGx',
    panelCode: 'SYN-PSYCH-PGX',
    panelDisplay: 'Synthetic Psychiatry PGx Panel',
    genes: ['CYP2C19', 'CYP2D6', 'HLA-A', 'HLA-B'],
  },
  {
    id: 'comprehensive',
    label: 'Comprehensive Starter',
    panelCode: 'SYN-COMP-PGX',
    panelDisplay: 'Synthetic Comprehensive PGx Panel',
    genes: ['CYP2C19', 'CYP2D6', 'CYP2C9', 'SLCO1B1', 'VKORC1', 'TPMT', 'NUDT15', 'DPYD'],
  },
];

export const labOrderChannelSchema = z.enum(['fhir-r4', 'hl7-v2']);
export type LabOrderChannel = z.infer<typeof labOrderChannelSchema>;

export const labOrderStatusSchema = z.enum(['draft', 'submitted', 'specimen-received', 'in-progress', 'resulted', 'cancelled', 'failed']);
export type LabOrderStatus = z.infer<typeof labOrderStatusSchema>;

export const specimenTypeSchema = z.enum(['buccal-swab', 'whole-blood', 'saliva', 'dna']);
export type SpecimenType = z.infer<typeof specimenTypeSchema>;

export const prioritySchema = z.enum(['routine', 'urgent', 'stat']);
export type OrderPriority = z.infer<typeof prioritySchema>;

export const tatTierSchema = z.enum(['standard-5d', 'expedited-48h', 'rapid-24h']);
export type TatTier = z.infer<typeof tatTierSchema>;

export const labOrderDtoSchema = z.strictObject({
  id: z.uuid(),
  tenantId: z.string(),
  patientId: z.uuid(),
  createdBy: z.string(),
  orderNumber: z.string(),
  fillerOrderNumber: z.string().nullable(),
  channel: labOrderChannelSchema,
  status: labOrderStatusSchema,
  panelCode: z.string(),
  panelDisplay: z.string(),
  targetGenes: z.array(z.string()),
  specimenType: specimenTypeSchema,
  priority: prioritySchema,
  tatTier: tatTierSchema,
  consentRecordId: z.string(),
  assayManifestId: z.string().nullable(),
  outboundPayloadSha256: z.string(),
  submittedAt: z.string().nullable(),
  resultedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  linkedReportId: z.uuid().nullable().optional(),
  tatBreachedAt: z.string().nullable().optional(),
  slaTargetHours: z.number(),
  elapsedHours: z.number().nullable(),
  slaRemainingHours: z.number().nullable().optional(),
  slaStatus: z.enum(['on-track', 'at-risk', 'breached', 'met', 'closed']).optional(),
  synthetic: z.literal(true),
  clinicalUse: z.literal('not-approved'),
  actionable: z.literal(false),
});
export type LabOrderDto = z.infer<typeof labOrderDtoSchema>;

const listLabOrdersResponseSchema = z.strictObject({
  data: z.array(labOrderDtoSchema),
});

export const createLabOrderResponseSchema = z.strictObject({
  order: labOrderDtoSchema,
  outboundPayload: z.strictObject({
    channel: labOrderChannelSchema,
    sha256: z.string(),
    fhirBundle: z.record(z.string(), z.unknown()).optional(),
    hl7Message: z.string().optional(),
  }),
});
export type CreateLabOrderResponse = z.infer<typeof createLabOrderResponseSchema>;

export interface CreateLabOrderRequest {
  patientId: string;
  channel: LabOrderChannel;
  orderingOrganization: string;
  panelCode: string;
  panelDisplay: string;
  targetGenes: AllowlistedPgxGene[];
  specimenType: SpecimenType;
  priority: OrderPriority;
  tatTier: TatTier;
  consentRecordId: string;
}

export type LabOrdersRead = { kind: 'loaded'; orders: LabOrderDto[] } | { kind: 'unavailable' };

export const MAX_INGESTION_FILE_BYTES = 2 * 1024 * 1024;

export const ingestionChannelSchema = z.enum(['fhir-r4-genomics-3.0.0', 'hl7-v2-oru-r01']);
export type IngestionChannel = z.infer<typeof ingestionChannelSchema>;

export const ingestionStatusSchema = z.enum(['ready', 'held']);
export type IngestionStatus = z.infer<typeof ingestionStatusSchema>;

export const holdReasonSchema = z.strictObject({
  code: z.string(),
  message: z.string(),
  path: z.string().optional(),
});
export type HoldReasonDto = z.infer<typeof holdReasonSchema>;

export const canonicalCallSchema = z.looseObject({
  kind: z.string(),
  originalText: z.string(),
  value: z.string().nullable().optional(),
  copyNumber: z.number().nullable().optional(),
});

export const referenceCertaintySchema = z.enum(['confirmed-reference', 'assumed-reference-not-assayed', 'confirmed-variant', 'confirmed-variant-unphased-cnv', 'no-call']);
export type ReferenceCertainty = z.infer<typeof referenceCertaintySchema>;

export const residualRiskBandSchema = z.enum(['low', 'moderate', 'elevated']);
export type ResidualRiskBand = z.infer<typeof residualRiskBandSchema>;

export const residualRiskSchema = z.strictObject({
  group: z.string(),
  missedActionableAlleleFreqSum: z.number(),
  residualRiskBand: residualRiskBandSchema,
  topMissedAlleles: z.array(z.string()),
});
export type ResidualRiskDto = z.infer<typeof residualRiskSchema>;

export const canonicalFindingSchema = z.looseObject({
  findingId: z.string(),
  gene: z.string(),
  hgncId: z.string(),
  loincCode: z.string().nullable().optional(),
  status: z.string(),
  analyticalState: z.string(),
  reportedCall: canonicalCallSchema.nullable().optional(),
  labPhenotype: z.string().nullable().optional(),
  labActivityScore: z.number().nullable().optional(),
  copyNumber: z.number().nullable().optional(),
  limitations: z.array(z.string()).optional(),
  sourceObservationRef: z.string().nullable().optional(),
  referenceCertainty: referenceCertaintySchema.optional(),
  hybridDetectionDegraded: z.boolean().optional(),
  residualRisk: residualRiskSchema.nullable().optional(),
});
export type CanonicalFindingDto = z.infer<typeof canonicalFindingSchema>;

export const ingestionReceiptSchema = z.strictObject({
  id: z.uuid(),
  tenantId: z.string(),
  orderId: z.uuid().nullable(),
  createdBy: z.string(),
  channel: ingestionChannelSchema,
  status: ingestionStatusSchema,
  rawPayloadSha256: z.string(),
  rawPayloadBytes: z.number(),
  sourceReportId: z.string().nullable(),
  placerOrderNumber: z.string().nullable(),
  fillerOrderNumber: z.string().nullable(),
  holdReasons: z.array(holdReasonSchema),
  canonicalResult: z.looseObject({
    assay: z
      .looseObject({
        manifestId: z.string().optional(),
        manifestSha256: z.string().optional(),
      })
      .optional(),
    findings: z.array(canonicalFindingSchema).optional(),
  }),
  auditAttachments: z.array(z.unknown()),
  receivedAt: z.string(),
});
export type IngestionReceiptDto = z.infer<typeof ingestionReceiptSchema>;

export const getLabOrderResponseSchema = z.strictObject({
  order: labOrderDtoSchema,
  receipts: z.array(ingestionReceiptSchema),
});
export type GetLabOrderResponse = z.infer<typeof getLabOrderResponseSchema>;

const LIST_FAILED = 'Could not load PGx lab orders.';
const CREATE_FAILED = 'Could not create the PGx lab order.';
const GET_ORDER_FAILED = 'Could not load ingestion receipts for this order.';
const INGEST_FAILED = 'Could not ingest the structured laboratory result.';

export async function listLabOrders(apiFetch: ApiFetch, patientId: string, signal?: AbortSignal): Promise<LabOrdersRead> {
  try {
    const response = await apiFetch(`/api/v1/lab-orders?patientId=${encodeURIComponent(patientId)}`, { signal });
    if (response.status === 503 || response.status === 404) return { kind: 'unavailable' };
    if (!response.ok) throw new SubmitError(LIST_FAILED, response.status);
    const parsed = listLabOrdersResponseSchema.parse(await response.json());
    return { kind: 'loaded', orders: parsed.data };
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(LIST_FAILED);
  }
}

export async function listLabOrdersQueue(apiFetch: ApiFetch, limit = 25, signal?: AbortSignal): Promise<LabOrdersRead> {
  try {
    const response = await apiFetch(`/api/v1/lab-orders?limit=${limit}`, { signal });
    if (response.status === 503 || response.status === 404) return { kind: 'unavailable' };
    if (!response.ok) throw new SubmitError(LIST_FAILED, response.status);
    const parsed = listLabOrdersResponseSchema.parse(await response.json());
    return { kind: 'loaded', orders: parsed.data };
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(LIST_FAILED);
  }
}

export async function createLabOrder(apiFetch: ApiFetch, body: CreateLabOrderRequest, signal?: AbortSignal): Promise<CreateLabOrderResponse> {
  try {
    const response = await apiFetch('/api/v1/lab-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw new SubmitError(CREATE_FAILED, response.status);
    return createLabOrderResponseSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(CREATE_FAILED);
  }
}

export async function getLabOrder(apiFetch: ApiFetch, orderId: string, signal?: AbortSignal): Promise<GetLabOrderResponse> {
  try {
    const response = await apiFetch(`/api/v1/lab-orders/${encodeURIComponent(orderId)}`, { signal });
    if (!response.ok) throw new SubmitError(GET_ORDER_FAILED, response.status);
    return getLabOrderResponseSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(GET_ORDER_FAILED);
  }
}

export async function ingestFhirResult(apiFetch: ApiFetch, payload: string, signal?: AbortSignal): Promise<IngestionReceiptDto> {
  try {
    const response = await apiFetch('/api/v1/lab-orders/ingest/fhir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload }),
      signal,
    });
    if (!response.ok) throw new SubmitError(INGEST_FAILED, response.status);
    return ingestionReceiptSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(INGEST_FAILED);
  }
}

export async function ingestHl7Result(apiFetch: ApiFetch, message: string, signal?: AbortSignal): Promise<IngestionReceiptDto> {
  try {
    const response = await apiFetch('/api/v1/lab-orders/ingest/hl7', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
      signal,
    });
    if (!response.ok) throw new SubmitError(INGEST_FAILED, response.status);
    return ingestionReceiptSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError(INGEST_FAILED);
  }
}
