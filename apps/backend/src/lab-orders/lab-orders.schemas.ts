import {
  ALLOWLISTED_PGX_GENES,
  assayCoverageManifestSchema,
  biogeographicalGroupSchema,
  pgxCnvRegionCountsSchema,
  type AssayCoverageManifest,
  type BiogeographicalGroup,
  type FhirOrderBundle,
  type PgxAuditAttachment,
  type PgxCanonicalIngestionResult,
  type PgxCanonicalIngestionResultV11,
  type PgxCnvRegionCounts,
  type PgxHoldReason,
} from '@telesphoros/fhir-utils';
import { z } from 'zod';

const allowlistedGeneSymbol = z.enum(ALLOWLISTED_PGX_GENES.map((g) => g.symbol) as [string, ...string[]]);
const safeId = z.string().regex(/^[A-Za-z0-9._:-]{1,96}$/, 'Use safe ASCII identifier characters.');
const nonBlank = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => v.trim().length > 0, 'Value cannot be blank.');

export const LAB_ORDER_CHANNELS = ['fhir-r4', 'hl7-v2'] as const;
export type LabOrderChannel = (typeof LAB_ORDER_CHANNELS)[number];

export const LAB_ORDER_STATUSES = ['draft', 'submitted', 'specimen-received', 'in-progress', 'resulted', 'cancelled', 'failed'] as const;
export type LabOrderStatus = (typeof LAB_ORDER_STATUSES)[number];

/** The orders someone still has to act on or wait for (spec 066 section 8.1). A failed order is one of them. */
export const OPEN_LAB_ORDER_STATUSES = ['draft', 'submitted', 'specimen-received', 'in-progress', 'failed'] as const satisfies readonly LabOrderStatus[];

export const TAT_TIER_HOURS: Record<'standard-5d' | 'expedited-48h' | 'rapid-24h', number> = {
  'standard-5d': 120,
  'expedited-48h': 48,
  'rapid-24h': 24,
};

export const createLabOrderSchema = z.strictObject({
  patientId: z.uuid(),
  orderNumber: safeId.optional(),
  channel: z.enum(LAB_ORDER_CHANNELS),
  orderingOrganization: nonBlank(120),
  panelCode: nonBlank(40),
  panelDisplay: nonBlank(160),
  targetGenes: z
    .array(allowlistedGeneSymbol)
    .min(1)
    .max(30)
    .refine((genes) => new Set(genes).size === genes.length, 'Duplicate target gene in order.'),
  specimenType: z.enum(['buccal-swab', 'whole-blood', 'saliva', 'dna']),
  priority: z.enum(['routine', 'urgent', 'stat']).default('routine'),
  tatTier: z.enum(['standard-5d', 'expedited-48h', 'rapid-24h']).default('expedited-48h'),
  consentRecordId: safeId,
  assayManifestId: safeId.optional(),
  practitionerNpi: z
    .string()
    .regex(/^\d{10}$/, 'NPI must be 10 digits.')
    .optional(),
  callbackEndpointId: safeId.optional(),
});
export type CreateLabOrderInput = z.infer<typeof createLabOrderSchema>;

const queryFlag = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const listLabOrdersQuerySchema = z
  .strictObject({
    patientId: z.uuid().optional(),
    status: z.enum(LAB_ORDER_STATUSES).optional(),
    /** Only the open orders, grouped and counted (spec 066 section 8.1). */
    open: queryFlag,
    /** Only the orders the caller created. */
    mine: queryFlag,
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(100_000).optional(),
  })
  .refine((query) => !(query.open && query.status), { path: ['status'], message: 'Use open or status, not both.' });
export type ListLabOrdersQuery = z.infer<typeof listLabOrdersQuerySchema>;

/** What a repository filters by. `createdBy` is the verified caller, for `mine`; it never comes from the request. */
export interface LabOrdersFilter {
  patientId?: string | undefined;
  createdBy?: string | undefined;
  limit: number;
  offset?: number | undefined;
}

const acmBindingFields = {
  assayManifest: assayCoverageManifestSchema.optional(),
  biogeographicalGroup: biogeographicalGroupSchema.optional(),
  failedLociByGene: z.record(z.string(), z.array(z.string().min(1).max(40)).max(50)).optional(),
  cnvRegionCountsByGene: z.record(z.string(), pgxCnvRegionCountsSchema).optional(),
};

export interface IngestAssayBindingOptions {
  readonly assayManifest?: AssayCoverageManifest;
  readonly biogeographicalGroup?: BiogeographicalGroup;
  readonly failedLociByGene?: Readonly<Record<string, readonly string[]>>;
  readonly cnvRegionCountsByGene?: Readonly<Record<string, PgxCnvRegionCounts>>;
}

export const ingestFhirBodySchema = z.strictObject({
  payload: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
  ...acmBindingFields,
});
export type IngestFhirBody = z.infer<typeof ingestFhirBodySchema>;

export const ingestHl7BodySchema = z.strictObject({
  message: z.string().min(1),
  ...acmBindingFields,
});
export type IngestHl7Body = z.infer<typeof ingestHl7BodySchema>;

export type LabOrderSlaStatus = 'on-track' | 'at-risk' | 'breached' | 'met' | 'closed';

export interface LabOrderRecord {
  id: string;
  tenantId: string;
  patientId: string;
  createdBy: string;
  orderNumber: string;
  fillerOrderNumber: string | null;
  channel: LabOrderChannel;
  status: LabOrderStatus;
  panelCode: string;
  panelDisplay: string;
  targetGenes: string[];
  specimenType: 'buccal-swab' | 'whole-blood' | 'saliva' | 'dna';
  priority: 'routine' | 'urgent' | 'stat';
  tatTier: 'standard-5d' | 'expedited-48h' | 'rapid-24h';
  consentRecordId: string;
  assayManifestId: string | null;
  outboundPayloadSha256: string;
  linkedReportId: string | null;
  tatBreachedAt: string | null;
  submittedAt: string | null;
  resultedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LabOrderDto extends LabOrderRecord {
  slaTargetHours: number;
  elapsedHours: number | null;
  slaRemainingHours: number | null;
  slaStatus: LabOrderSlaStatus;
  synthetic: true;
  clinicalUse: 'not-approved';
  actionable: false;
}

/** The groups of the open list, in the order they are shown (spec 066 section 8.1). */
export const OPEN_LAB_ORDER_GROUPS = ['attention', 'lateOrAtRisk', 'onTrack', 'notSubmitted'] as const;
export type OpenLabOrderGroup = (typeof OPEN_LAB_ORDER_GROUPS)[number];
export type OpenLabOrderCounts = Record<OpenLabOrderGroup, number>;

export interface OpenLabOrdersMeta {
  total: number;
  limit: number;
  offset: number;
  /** Counted over every match, not the page. */
  counts: OpenLabOrderCounts;
}

export interface CreateLabOrderResponse {
  order: LabOrderDto;
  outboundPayload: {
    channel: LabOrderChannel;
    sha256: string;
    fhirBundle?: FhirOrderBundle;
    hl7Message?: string;
  };
}

export interface IngestionReceiptRecord {
  id: string;
  tenantId: string;
  orderId: string | null;
  createdBy: string;
  channel: 'fhir-r4-genomics-3.0.0' | 'hl7-v2-oru-r01';
  status: 'ready' | 'held';
  rawPayloadSha256: string;
  rawPayloadBytes: number;
  sourceReportId: string | null;
  placerOrderNumber: string | null;
  fillerOrderNumber: string | null;
  holdReasons: PgxHoldReason[];
  canonicalResult: PgxCanonicalIngestionResult | PgxCanonicalIngestionResultV11;
  auditAttachments: PgxAuditAttachment[];
  receivedAt: string;
}
