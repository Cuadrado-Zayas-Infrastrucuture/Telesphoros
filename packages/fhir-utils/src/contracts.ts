import { z } from 'zod';
import { ALLOWLISTED_PGX_GENES, HOLD_REASON_CODES } from './terminology';

export const PGX_INGESTION_SCHEMA_VERSION = 'pgx-ingestion-1.0' as const;
export const MAX_INGESTION_BYTES = 2 * 1024 * 1024;
/** Laboratory notes are often a paragraph or more. A report over either limit is held with the reason (see finish-ingestion.ts). */
export const MAX_NOTE_LENGTH = 4000;
export const MAX_NOTES = 100;
export const MAX_HOLD_MESSAGE_LENGTH = 300;
export const MAX_PATH_LENGTH = 160;

const nonBlank = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim().length > 0, 'Value cannot be blank.');

const safeIdentifier = z.string().regex(/^[A-Za-z0-9._:-]{1,96}$/, 'Identifier must use safe ASCII characters.');
const isoInstant = z.iso.datetime({ offset: true });
const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/);
const allowlistedGeneSymbol = z.enum(ALLOWLISTED_PGX_GENES.map((g) => g.symbol) as [string, ...string[]]);

export const pgxLabOrderRequestSchema = z.strictObject({
  orderId: safeIdentifier,
  tenantId: safeIdentifier,
  /** Pseudonymous or synthetic patient reference (never raw PHI in synthetic fixtures). */
  patientRef: safeIdentifier,
  patientDob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
    .optional(),
  practitionerRef: safeIdentifier,
  practitionerNpi: z
    .string()
    .regex(/^\d{10}$/, 'NPI must be 10 digits.')
    .optional(),
  orderingOrganization: nonBlank(120),
  panelCode: nonBlank(40),
  panelDisplay: nonBlank(160),
  targetGenes: z
    .array(allowlistedGeneSymbol)
    .min(1)
    .max(30)
    .refine((genes) => new Set(genes).size === genes.length, 'Duplicate target gene in order.'),
  specimenType: z.enum(['buccal-swab', 'whole-blood', 'saliva', 'dna']),
  priority: z.enum(['routine', 'urgent', 'stat']),
  tatTier: z.enum(['standard-5d', 'expedited-48h', 'rapid-24h']),
  consentRecordId: safeIdentifier,
  authoredOn: isoInstant,
  callbackEndpointId: safeIdentifier.optional(),
  synthetic: z.boolean(),
  clinicalUse: z.literal('not-approved'),
});
export type PgxLabOrderRequest = z.infer<typeof pgxLabOrderRequestSchema>;

export const pgxHoldReasonSchema = z.strictObject({
  code: z.enum(HOLD_REASON_CODES),
  message: nonBlank(MAX_HOLD_MESSAGE_LENGTH),
  path: nonBlank(MAX_PATH_LENGTH).optional(),
});
export type PgxHoldReason = z.infer<typeof pgxHoldReasonSchema>;

/**
 * Typed discrete evidence. `originalText` is always preserved verbatim from the
 * external laboratory payload so downstream reviewers can audit exact source text.
 */
export const pgxCanonicalCallSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('diplotype'),
    originalText: nonBlank(200),
    value: nonBlank(80),
    copyNumber: z.number().int().min(0).max(20).nullable(),
  }),
  z.strictObject({
    kind: z.literal('allele'),
    originalText: nonBlank(200),
    value: nonBlank(80),
  }),
  z.strictObject({
    kind: z.literal('variant'),
    originalText: nonBlank(200),
    hgvs: nonBlank(160),
  }),
  z.strictObject({
    kind: z.literal('copy-number'),
    originalText: nonBlank(200),
    copyNumber: z.number().int().min(0).max(20),
  }),
  z.strictObject({
    kind: z.literal('unresolved'),
    originalText: nonBlank(200),
    candidates: z.array(nonBlank(80)).max(20),
  }),
]);
export type PgxCanonicalCall = z.infer<typeof pgxCanonicalCallSchema>;

export const pgxCanonicalFindingSchema = z.strictObject({
  findingId: nonBlank(120),
  gene: allowlistedGeneSymbol,
  hgncId: z.string().regex(/^HGNC:\d+$/),
  loincCode: nonBlank(32),
  status: z.enum(['final', 'amended', 'corrected', 'preliminary', 'cancelled', 'entered-in-error', 'unknown']),
  analyticalState: z.enum(['resolved', 'no-call', 'ambiguous', 'not-tested']),
  reportedCall: pgxCanonicalCallSchema.nullable(),
  labPhenotype: nonBlank(160).nullable(),
  labActivityScore: z.number().min(0).max(20).nullable(),
  copyNumber: z.number().int().min(0).max(20).nullable(),
  limitations: z.array(nonBlank(MAX_NOTE_LENGTH)).max(MAX_NOTES),
  sourceObservationRef: nonBlank(160),
});
export type PgxCanonicalFinding = z.infer<typeof pgxCanonicalFindingSchema>;

export const pgxAuditAttachmentSchema = z.strictObject({
  contentType: z.literal('application/pdf'),
  title: nonBlank(160),
  sha256: sha256Hex,
  sizeBytes: z.number().int().min(1),
  sourceRef: nonBlank(160),
});
export type PgxAuditAttachment = z.infer<typeof pgxAuditAttachmentSchema>;

export const pgxIngestionProvenanceSchema = z.strictObject({
  rawPayloadSha256: sha256Hex,
  rawPayloadBytes: z.number().int().min(0),
  sourceReportId: nonBlank(120).nullable(),
  placerOrderNumber: nonBlank(120).nullable(),
  fillerOrderNumber: nonBlank(120).nullable(),
  laboratoryId: nonBlank(120).nullable(),
  issuedAt: nonBlank(64).nullable(),
  receivedAt: isoInstant,
  reportStatus: nonBlank(40).nullable(),
  fhirProfile: nonBlank(200).optional(),
  hl7MessageControlId: nonBlank(120).optional(),
  hl7Version: nonBlank(32).optional(),
});
export type PgxIngestionProvenance = z.infer<typeof pgxIngestionProvenanceSchema>;

export const pgxCanonicalIngestionResultSchema = z.strictObject({
  schemaVersion: z.literal(PGX_INGESTION_SCHEMA_VERSION),
  channel: z.enum(['fhir-r4-genomics-3.0.0', 'hl7-v2-oru-r01']),
  status: z.enum(['ready', 'held']),
  holdReasons: z.array(pgxHoldReasonSchema),
  synthetic: z.boolean(),
  clinicalUse: z.literal('not-approved'),
  actionable: z.literal(false),
  provenance: pgxIngestionProvenanceSchema,
  patientReference: nonBlank(120).nullable(),
  assay: z.strictObject({
    provided: z.boolean(),
    method: nonBlank(200).nullable(),
    referenceAssembly: nonBlank(80).nullable(),
    nomenclatureVersion: nonBlank(80).nullable(),
    limitations: z.array(nonBlank(MAX_NOTE_LENGTH)).max(MAX_NOTES),
  }),
  findings: z.array(pgxCanonicalFindingSchema),
  auditAttachments: z.array(pgxAuditAttachmentSchema),
});
export type PgxCanonicalIngestionResult = z.infer<typeof pgxCanonicalIngestionResultSchema>;

export interface ParseOptions {
  /** ISO-8601 receipt timestamp with offset. Defaults to current UTC time. */
  receivedAt?: string;
  /** Maximum accepted raw payload size in bytes. Defaults to MAX_INGESTION_BYTES (2 MiB). */
  maxBytes?: number;
  /** Marks the parsed envelope as synthetic (default true while clinical hold is active). */
  synthetic?: boolean;
}

export const PGX_INGESTION_V1_1_SCHEMA_VERSION = 'pgx-ingestion-1.1' as const;

export const PGX_REFERENCE_CERTAINTIES = ['confirmed-reference', 'assumed-reference-not-assayed', 'confirmed-variant', 'confirmed-variant-unphased-cnv', 'no-call'] as const;
export const pgxReferenceCertaintySchema = z.enum(PGX_REFERENCE_CERTAINTIES);
export type PgxReferenceCertainty = z.infer<typeof pgxReferenceCertaintySchema>;

export const pgxCnvRegionCountsSchema = z.strictObject({
  intron2: z.number().int().min(0).max(20).nullable().optional(),
  intron6: z.number().int().min(0).max(20).nullable().optional(),
  exon9: z.number().int().min(0).max(20).nullable().optional(),
});
export type PgxCnvRegionCounts = z.infer<typeof pgxCnvRegionCountsSchema>;

export const pgxCanonicalFindingV11Schema = pgxCanonicalFindingSchema.extend({
  referenceCertainty: pgxReferenceCertaintySchema,
  cnvRegionCounts: pgxCnvRegionCountsSchema.nullable().optional(),
  hybridDetectionDegraded: z.boolean().optional(),
  residualRisk: z
    .strictObject({
      group: z.string().min(1).max(64),
      missedActionableAlleleFreqSum: z.number().min(0).max(1),
      residualRiskBand: z.enum(['low', 'moderate', 'elevated']),
      topMissedAlleles: z.array(nonBlank(40)).max(5),
    })
    .nullable()
    .optional(),
});
export type PgxCanonicalFindingV11 = z.infer<typeof pgxCanonicalFindingV11Schema>;

export const pgxCanonicalIngestionResultV11Schema = z.strictObject({
  schemaVersion: z.literal(PGX_INGESTION_V1_1_SCHEMA_VERSION),
  channel: z.enum(['fhir-r4-genomics-3.0.0', 'hl7-v2-oru-r01']),
  status: z.enum(['ready', 'held']),
  holdReasons: z.array(pgxHoldReasonSchema),
  synthetic: z.boolean(),
  clinicalUse: z.literal('not-approved'),
  actionable: z.literal(false),
  provenance: pgxIngestionProvenanceSchema,
  patientReference: nonBlank(120).nullable(),
  assay: z.strictObject({
    provided: z.boolean(),
    manifestId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,95}$/),
    manifestSha256: sha256Hex,
    method: nonBlank(200).nullable(),
    referenceAssembly: nonBlank(80).nullable(),
    nomenclatureVersion: nonBlank(80).nullable(),
    limitations: z.array(nonBlank(MAX_NOTE_LENGTH)).max(MAX_NOTES),
  }),
  findings: z.array(pgxCanonicalFindingV11Schema),
  auditAttachments: z.array(pgxAuditAttachmentSchema),
});
export type PgxCanonicalIngestionResultV11 = z.infer<typeof pgxCanonicalIngestionResultV11Schema>;

export interface BindAssayManifestOptions {
  readonly biogeographicalGroup?: import('./assay-coverage-manifest').BiogeographicalGroup;
  /** Map of gene symbol -> failed rsIDs (QC dropout) from upstream caller. */
  readonly failedLociByGene?: Readonly<Record<string, readonly string[]>>;
  /** Map of gene symbol -> per-region CNV probe counts (e.g., CopyCaller Intron 2/6/Exon 9). */
  readonly cnvRegionCountsByGene?: Readonly<Record<string, PgxCnvRegionCounts>>;
}
