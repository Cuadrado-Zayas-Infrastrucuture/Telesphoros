import type { IngestionChannel, IngestionStatus, LabOrderChannel, LabOrderDto, LabOrderStatus, OpenLabOrderGroup } from '@/lib/labOrders';

/**
 * Spec 058 Slices 1–2: PGx lab orders & fail-closed structured ingestion UI copy
 * (**draft wording, awaiting founder G3 review**; zero reassurance terms).
 */
export const LAB_ORDERS_WORDS = {
  heading: 'PGx lab orders',
  syntheticBanner: 'Synthetic data only. Not approved for clinical use. No live external lab dispatch.',
  loading: 'Loading PGx lab orders…',
  unavailable: 'PGx lab ordering is not available in this environment.',
  failed: 'Could not load PGx lab orders.',
  retry: 'Retry PGx lab orders',
  empty: 'No PGx lab orders are recorded for this patient.',
  newOrder: 'New PGx lab order',
  closeComposer: 'Cancel order',
  presetsLabel: 'Synthetic panel presets',
  channelLabel: 'Exchange channel',
  panelCodeLabel: 'Panel code',
  panelDisplayLabel: 'Panel display name',
  specimenLabel: 'Specimen type',
  priorityLabel: 'Priority',
  tatTierLabel: 'Turnaround SLA tier',
  organizationLabel: 'Ordering organization',
  consentLabel: 'Consent record ID',
  genesLabel: 'Target pharmacogenes (select at least one)',
  submit: 'Create synthetic lab order',
  submitting: 'Creating order…',
  validationGenes: 'Select at least one allowlisted pharmacogene.',
  validationRequired: 'Complete organization, panel code, panel display name, and consent record ID.',
  createFailed: 'Could not create the PGx lab order.',
  payloadHeading: 'Deterministic outbound payload',
  copyPayload: 'Copy outbound payload',
  copiedPayload: 'Copied',
  copyFailed: 'Copy failed',
  copiedAnnouncement: 'Outbound lab order payload copied.',
  copyFailedAnnouncement: 'Could not copy outbound lab order payload.',
  shaLabel: 'Payload SHA-256:',
  genesPrefix: 'Target genes:',
} as const;

export const LAB_ORDER_STATUS_LABELS: Readonly<Record<LabOrderStatus, string>> = {
  draft: 'Draft',
  submitted: 'Submitted',
  'specimen-received': 'Specimen received',
  'in-progress': 'In progress',
  resulted: 'Resulted',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

/** Spec 066 section 8.1: the open list's group headings. */
export const OPEN_LAB_ORDER_GROUP_LABELS: Readonly<Record<OpenLabOrderGroup, string>> = {
  attention: 'Needs attention',
  lateOrAtRisk: 'Late or at risk',
  onTrack: 'On track',
  notSubmitted: 'Not submitted',
};

/**
 * How an open order stands against its own target, in whole hours, never rounded in the order's favour while time is left. Null where no time
 * is shown: a draft was not sent, and a failed order is not being timed.
 */
export function labOrderTiming(order: LabOrderDto): string | null {
  if (order.status === 'draft' || order.status === 'failed') return null;
  const late = order.slaStatus === 'breached';
  if (order.slaRemainingHours === null || order.slaRemainingHours === undefined) return late ? 'Late' : 'Time left is not known';
  const hours = Math.floor(Math.abs(order.slaRemainingHours));
  // The turnaround check can have marked an order late that still has time by the clock: the mark wins, without a number that contradicts it.
  if (late && order.slaRemainingHours > 0) return 'Late';
  const amount = hours === 0 ? 'Less than 1 hour' : hours === 1 ? '1 hour' : `${hours} hours`;
  return `${amount} ${late ? 'late' : 'left'}`;
}

export const LAB_ORDER_CHANNEL_LABELS: Readonly<Record<LabOrderChannel, string>> = {
  'fhir-r4': 'FHIR R4',
  'hl7-v2': 'HL7 v2',
};

export const SPECIMEN_LABELS = {
  'buccal-swab': 'Buccal swab',
  'whole-blood': 'Whole blood',
  saliva: 'Saliva',
  dna: 'Extracted DNA',
} as const;

export const PRIORITY_LABELS = {
  routine: 'Routine',
  urgent: 'Urgent',
  stat: 'STAT',
} as const;

export const TAT_TIER_LABELS = {
  'standard-5d': 'Standard (5 days / 120h)',
  'expedited-48h': 'Expedited (48h)',
  'rapid-24h': 'Rapid (24h)',
} as const;

export const INGESTION_WORDS = {
  openWorkbench: 'Ingest structured result',
  closeWorkbench: 'Close ingestion workbench',
  workbenchHeading: 'Structured result ingestion workbench',
  formatLabel: 'Ingestion format',
  fileLabel: 'Load local synthetic file (.json, .hl7, .txt — max 2 MiB)',
  fileTooLarge: 'Selected file exceeds the 2 MiB payload limit.',
  fileReadFailed: 'Could not read the selected local file.',
  payloadLabel: 'Structured laboratory payload',
  payloadPlaceholderFhir: 'Paste synthetic FHIR R4 Genomics DiagnosticReport or Bundle JSON…',
  payloadPlaceholderHl7: 'Paste synthetic HL7 v2 ORU^R01 message segments…',
  validationEmpty: 'Paste or load a synthetic structured laboratory payload before ingesting.',
  submit: 'Ingest synthetic result',
  submitting: 'Ingesting result…',
  submitFailed: 'Could not ingest the structured laboratory result.',
  inspectReceipts: 'Inspect receipts',
  hideReceipts: 'Hide receipts',
  loadingReceipts: 'Loading ingestion receipts…',
  receiptsFailed: 'Could not load ingestion receipts for this order.',
  receiptsEmpty: 'No ingestion receipts are recorded for this order.',
  receiptHeading: 'Ingestion receipt',
  holdBanner: 'Fail-closed hold active. Review every hold reason before taking further action.',
  holdReasonsLabel: 'Hold reasons:',
  findingsLabel: 'Parsed canonical findings',
  findingsEmpty: 'No canonical findings were extracted from this payload.',
  placerLabel: 'Placer order:',
  fillerLabel: 'Filler order:',
  reportLabel: 'Source report:',
  shaLabel: 'Raw SHA-256:',
  receivedPrefix: 'Received',
  acmManifestLabel: 'Assay manifest:',
  hybridDegradedNotice: 'CYP2D6 structural hybrid detection degraded (incomplete CNV probes)',
  missedAllelesPrefix: 'Untested alleles:',
} as const;

export const RECEIPT_STATUS_LABELS: Readonly<Record<IngestionStatus, string>> = {
  ready: 'Ready',
  held: 'Held',
};

export const RECEIPT_CHANNEL_LABELS: Readonly<Record<IngestionChannel, string>> = {
  'fhir-r4-genomics-3.0.0': 'FHIR R4 Genomics 3.0.0',
  'hl7-v2-oru-r01': 'HL7 v2 ORU^R01',
};

export const REFERENCE_CERTAINTY_LABELS: Readonly<Record<import('@/lib/labOrders').ReferenceCertainty, string>> = {
  'confirmed-reference': 'Confirmed reference (*1)',
  'assumed-reference-not-assayed': 'Assumed reference (*1 — not assayed)',
  'confirmed-variant': 'Confirmed variant',
  'confirmed-variant-unphased-cnv': 'Unphased CNV candidate set',
  'no-call': 'No call',
};

export const RESIDUAL_RISK_BAND_LABELS: Readonly<Record<import('@/lib/labOrders').ResidualRiskBand, string>> = {
  low: 'Residual false-negative risk: lower',
  moderate: 'Residual false-negative risk: moderate',
  elevated: 'Residual false-negative risk: elevated',
};
