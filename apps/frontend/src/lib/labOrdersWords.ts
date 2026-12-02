import type { LabOrderChannel, LabOrderStatus } from '@/lib/labOrders';

/**
 * Spec 058 Slice 1: PGx lab orders UI copy (**draft wording, awaiting founder G3 review**; zero reassurance terms).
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
