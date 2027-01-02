import { z } from 'zod';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const date = z.iso.date();
const ucumUnit = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9./%{}[\]*^_+-]+$/, 'Use a valid UCUM unit token.');
const timezone = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Choose a recognized timezone.');

export const TREATMENT_EPISODE_STATUSES = ['active', 'paused', 'completed', 'discontinued'] as const;
export const TREATMENT_ROUTES = ['oral', 'sublingual', 'intravenous', 'intramuscular', 'subcutaneous', 'transdermal', 'topical', 'inhaled', 'rectal', 'other'] as const;
export const TREATMENT_DISCONTINUATION_REASONS = ['adverse-event', 'lack-of-efficacy', 'completed-course', 'pgx-guided-switch', 'patient-preference', 'other'] as const;
export const TREATMENT_INDICATION_SYSTEMS = ['ICD-10-CM', 'SNOMED-CT', 'LOCAL'] as const;
export const TREATMENT_EPISODE_SOURCES = ['clinician-entered', 'patient-reported'] as const;

export const TREATMENT_OBSERVATION_KINDS = ['baseline', 'follow-up', 'adverse-event', 'discontinuation'] as const;
export const TREATMENT_OUTCOME_CATEGORIES = ['improved', 'unchanged', 'worsened', 'adverse-event-stop', 'lack-of-efficacy-stop', 'completed', 'not-assessed'] as const;
export const TREATMENT_INSTRUMENT_CODES = ['PHQ-9', 'GAD-7', 'NRS-pain', 'INR', 'BP-systolic', 'BP-diastolic', 'CTCAE-v5', 'custom-coded'] as const;
export const TREATMENT_CODING_SYSTEMS = ['LOINC', 'SNOMED-CT', 'CTCAE', 'RXNORM', 'LOCAL'] as const;
export const TREATMENT_ADHERENCE_VALUES = ['taking-reported', 'partially-taking-reported', 'not-taking-reported', 'not-assessed'] as const;
export const TREATMENT_OBSERVATION_SOURCES = ['clinician-assessed', 'patient-reported'] as const;

export const TREATMENT_EPISODE_WRITES_PAUSED = 'treatment-episode-writes-paused';

export const treatmentEpisodeInputSchema = z
  .strictObject({
    requestId: uuid,
    episodeId: uuid.optional(),
    expectedVersion: z.int().min(1).max(1_000_000).optional(),
    medicationId: uuid,
    evaluationId: uuid.nullable(),
    decisionId: uuid.nullable(),
    status: z.enum(TREATMENT_EPISODE_STATUSES),
    startedOn: date,
    endedOn: date.nullable(),
    discontinuationReason: z.enum(TREATMENT_DISCONTINUATION_REASONS).nullable(),
    doseValue: z.number().finite().positive().max(1_000_000).nullable(),
    doseUnitUcum: ucumUnit.nullable(),
    route: z.enum(TREATMENT_ROUTES),
    frequency: z.string().trim().min(1).max(64),
    indicationSystem: z.enum(TREATMENT_INDICATION_SYSTEMS).nullable(),
    indicationCode: z.string().trim().min(1).max(64).nullable(),
    indicationDisplay: z.string().trim().min(1).max(200).nullable(),
    pgxGuided: z.boolean(),
    source: z.enum(TREATMENT_EPISODE_SOURCES),
    note: z.string().trim().min(1).max(1000).nullable(),
  })
  .superRefine((input, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (Boolean(input.episodeId) !== (input.expectedVersion !== undefined)) issue('episodeId', 'An existing treatment episode needs its current version.');
    if (input.endedOn !== null && input.endedOn < input.startedOn) issue('endedOn', 'The end date cannot precede the start date.');
    if (input.status === 'active' && (input.endedOn !== null || input.discontinuationReason !== null))
      issue('status', 'An active episode cannot carry an end date or discontinuation reason.');
    if (input.status === 'paused' && input.discontinuationReason !== null) issue('discontinuationReason', 'A paused episode cannot carry a discontinuation reason.');
    if (input.status === 'completed') {
      if (input.endedOn === null) issue('endedOn', 'A completed episode requires an end date.');
      if (input.discontinuationReason !== null && input.discontinuationReason !== 'completed-course')
        issue('discontinuationReason', 'A completed episode may only use completed-course or null.');
    }
    if (input.status === 'discontinued') {
      if (input.endedOn === null) issue('endedOn', 'A discontinued episode requires an end date.');
      if (input.discontinuationReason === null) issue('discontinuationReason', 'A discontinued episode requires a discontinuation reason.');
    }
    if ((input.doseValue === null) !== (input.doseUnitUcum === null)) issue('doseValue', 'Dose value and UCUM unit must be provided together.');
    const indicationParts = [input.indicationSystem !== null, input.indicationCode !== null, input.indicationDisplay !== null];
    if (indicationParts.some(Boolean) && !indicationParts.every(Boolean)) issue('indicationCode', 'Indication system, code and display must be provided together.');
  });
export type TreatmentEpisodeInput = z.infer<typeof treatmentEpisodeInputSchema>;

export const treatmentObservationInputSchema = z
  .strictObject({
    requestId: uuid,
    episodeVersionId: uuid.optional(),
    observationKind: z.enum(TREATMENT_OBSERVATION_KINDS),
    observedOn: date,
    observedTimezone: timezone,
    outcomeCategory: z.enum(TREATMENT_OUTCOME_CATEGORIES),
    instrumentCode: z.enum(TREATMENT_INSTRUMENT_CODES).nullable(),
    instrumentVersion: z.string().trim().min(1).max(32).nullable(),
    codingSystem: z.enum(TREATMENT_CODING_SYSTEMS).nullable(),
    codingCode: z.string().trim().min(1).max(64).nullable(),
    scoreValue: z.number().finite().min(-1_000_000).max(1_000_000).nullable(),
    scoreUnitUcum: ucumUnit.nullable(),
    severityGrade: z.int().min(1).max(5).nullable(),
    adherence: z.enum(TREATMENT_ADHERENCE_VALUES),
    source: z.enum(TREATMENT_OBSERVATION_SOURCES),
    note: z.string().trim().min(1).max(1000).nullable(),
  })
  .superRefine((input, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (input.instrumentCode === null && input.instrumentVersion !== null) issue('instrumentVersion', 'Instrument version requires an instrument code.');
    if ((input.codingSystem === null) !== (input.codingCode === null)) issue('codingCode', 'Coding system and code must be provided together.');
    if (input.instrumentCode === 'custom-coded' && (!input.codingSystem || !input.codingCode))
      issue('codingSystem', 'A custom-coded instrument requires both coding system and coding code.');
    if ((input.scoreValue === null) !== (input.scoreUnitUcum === null)) issue('scoreValue', 'Score value and UCUM unit must be provided together.');
    if (input.severityGrade !== null && !['adverse-event', 'discontinuation'].includes(input.observationKind) && input.instrumentCode !== 'CTCAE-v5')
      issue('severityGrade', 'Severity grade applies to adverse-event, discontinuation or CTCAE-v5 observations.');
  });
export type TreatmentObservationInput = z.infer<typeof treatmentObservationInputSchema>;

export const treatmentEpisodeDtoSchema = z.strictObject({
  id: uuid,
  episodeId: uuid,
  patientId: uuid,
  patientLabel: z.string(),
  version: z.int().min(1),
  current: z.boolean(),
  medicationId: uuid,
  drugRxcui: z.string(),
  drugName: z.string(),
  evaluationId: uuid.nullable(),
  decisionId: uuid.nullable(),
  status: z.enum(TREATMENT_EPISODE_STATUSES),
  startedOn: date,
  endedOn: date.nullable(),
  discontinuationReason: z.enum(TREATMENT_DISCONTINUATION_REASONS).nullable(),
  doseValue: z.number().nullable(),
  doseUnitUcum: z.string().nullable(),
  route: z.enum(TREATMENT_ROUTES),
  frequency: z.string(),
  indicationSystem: z.enum(TREATMENT_INDICATION_SYSTEMS).nullable(),
  indicationCode: z.string().nullable(),
  indicationDisplay: z.string().nullable(),
  pgxGuided: z.boolean(),
  source: z.enum(TREATMENT_EPISODE_SOURCES),
  note: z.string().nullable(),
  noteRedacted: z.boolean(),
  observationCount: z.int().min(0),
  hasBaseline: z.boolean(),
  latestOutcomeCategory: z.enum(TREATMENT_OUTCOME_CATEGORIES).nullable(),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
});
export type TreatmentEpisodeDto = z.infer<typeof treatmentEpisodeDtoSchema>;

export const treatmentObservationDtoSchema = z.strictObject({
  id: uuid,
  episodeId: uuid,
  episodeVersionId: uuid,
  patientId: uuid,
  observationKind: z.enum(TREATMENT_OBSERVATION_KINDS),
  observedOn: date,
  observedTimezone: z.string(),
  outcomeCategory: z.enum(TREATMENT_OUTCOME_CATEGORIES),
  instrumentCode: z.enum(TREATMENT_INSTRUMENT_CODES).nullable(),
  instrumentVersion: z.string().nullable(),
  codingSystem: z.enum(TREATMENT_CODING_SYSTEMS).nullable(),
  codingCode: z.string().nullable(),
  scoreValue: z.number().nullable(),
  scoreUnitUcum: z.string().nullable(),
  severityGrade: z.int().min(1).max(5).nullable(),
  adherence: z.enum(TREATMENT_ADHERENCE_VALUES),
  source: z.enum(TREATMENT_OBSERVATION_SOURCES),
  note: z.string().nullable(),
  noteRedacted: z.boolean(),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
});
export type TreatmentObservationDto = z.infer<typeof treatmentObservationDtoSchema>;

export const treatmentEpisodeQuerySchema = z.strictObject({
  episodeId: uuid.optional(),
  scope: z.enum(['chart', 'group']).default('chart'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type TreatmentEpisodeQuery = z.infer<typeof treatmentEpisodeQuerySchema>;

export const treatmentObservationQuerySchema = z.strictObject({
  kind: z.enum(TREATMENT_OBSERVATION_KINDS).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type TreatmentObservationQuery = z.infer<typeof treatmentObservationQuerySchema>;

export const treatmentEpisodeParamSchema = z.strictObject({
  id: uuid,
  episodeId: uuid,
});
export type TreatmentEpisodeParam = z.infer<typeof treatmentEpisodeParamSchema>;

export const treatmentEpisodeListSchema = z.strictObject({
  items: z.array(treatmentEpisodeDtoSchema),
  page: z.int().min(1),
  hasMore: z.boolean(),
});
export type TreatmentEpisodeList = z.infer<typeof treatmentEpisodeListSchema>;

export const treatmentObservationListSchema = z.strictObject({
  items: z.array(treatmentObservationDtoSchema),
  page: z.int().min(1),
  hasMore: z.boolean(),
});
export type TreatmentObservationList = z.infer<typeof treatmentObservationListSchema>;

export const treatmentEpisodeSummaryQuerySchema = z.strictObject({});

export const treatmentEpisodeSummarySchema = z.strictObject({
  definition: z.literal('treatment-episode-outcomes-v1'),
  asOf: z.iso.datetime(),
  distinctPatients: z.int().min(0),
  distinctEpisodes: z.int().min(0),
  pgxGuidedEpisodes: z.int().min(0),
  episodesWithBaseline: z.int().min(0),
  episodesWithBaselineAndFollowup: z.int().min(0),
  adverseEventEpisodes: z.int().min(0),
  severeAdverseEventEpisodes: z.int().min(0),
  byStatus: z.strictObject({
    active: z.int().min(0),
    paused: z.int().min(0),
    completed: z.int().min(0),
    discontinued: z.int().min(0),
  }),
  byLatestOutcome: z.strictObject({
    improved: z.int().min(0),
    unchanged: z.int().min(0),
    worsened: z.int().min(0),
    adverseEventStop: z.int().min(0),
    lackOfEfficacyStop: z.int().min(0),
    completed: z.int().min(0),
    notAssessed: z.int().min(0),
    noObservation: z.int().min(0),
  }),
});
export type TreatmentEpisodeSummary = z.infer<typeof treatmentEpisodeSummarySchema>;

export const treatmentEpisodeAvailabilitySchema = z.strictObject({
  recording: z.enum(['enabled', 'paused']),
});
export type TreatmentEpisodeAvailability = z.infer<typeof treatmentEpisodeAvailabilitySchema>;
