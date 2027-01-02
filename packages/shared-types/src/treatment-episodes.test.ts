import { describe, expect, it } from 'vitest';
import { treatmentEpisodeInputSchema, treatmentObservationInputSchema } from './treatment-episodes';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

const baseEpisode = {
  requestId: UUID_1,
  medicationId: UUID_2,
  evaluationId: null,
  decisionId: null,
  status: 'active' as const,
  startedOn: '2026-12-15',
  endedOn: null,
  discontinuationReason: null,
  doseValue: 50,
  doseUnitUcum: 'mg',
  route: 'oral' as const,
  frequency: 'once daily',
  indicationSystem: 'ICD-10-CM' as const,
  indicationCode: 'F32.9',
  indicationDisplay: 'Major depressive disorder',
  pgxGuided: true,
  source: 'clinician-entered' as const,
  note: 'Started course.',
};

const baseObservation = {
  requestId: UUID_1,
  observationKind: 'baseline' as const,
  observedOn: '2026-12-15',
  observedTimezone: 'America/Puerto_Rico',
  outcomeCategory: 'not-assessed' as const,
  instrumentCode: 'PHQ-9' as const,
  instrumentVersion: '1.0',
  codingSystem: 'LOINC' as const,
  codingCode: '44261-6',
  scoreValue: 18,
  scoreUnitUcum: '{score}',
  severityGrade: null,
  adherence: 'taking-reported' as const,
  source: 'clinician-assessed' as const,
  note: 'Baseline PHQ-9 prior to SSRI initiation.',
};

describe('treatment episode and observation contracts', () => {
  it('accepts valid episodes and enforces status, date, dose, indication, and version invariants', () => {
    expect(treatmentEpisodeInputSchema.safeParse(baseEpisode).success).toBe(true);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, doseValue: 50, doseUnitUcum: null }).success).toBe(false);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, endedOn: '2026-12-20' }).success).toBe(false);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, status: 'discontinued', endedOn: '2026-12-20', discontinuationReason: null }).success).toBe(false);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, status: 'discontinued', endedOn: '2026-12-20', discontinuationReason: 'adverse-event' }).success).toBe(true);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, status: 'completed', endedOn: '2026-12-10' }).success).toBe(false);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, indicationCode: null }).success).toBe(false);
    expect(treatmentEpisodeInputSchema.safeParse({ ...baseEpisode, episodeId: UUID_1 }).success).toBe(false);
  });

  it('accepts starter instruments and enforces custom-coded, score/unit, severity, and timezone rules', () => {
    expect(treatmentObservationInputSchema.safeParse(baseObservation).success).toBe(true);
    expect(treatmentObservationInputSchema.safeParse({ ...baseObservation, instrumentCode: 'custom-coded', codingSystem: null, codingCode: null }).success).toBe(false);
    expect(treatmentObservationInputSchema.safeParse({ ...baseObservation, scoreValue: 12, scoreUnitUcum: null }).success).toBe(false);
    expect(treatmentObservationInputSchema.safeParse({ ...baseObservation, severityGrade: 3 }).success).toBe(false);
    expect(
      treatmentObservationInputSchema.safeParse({
        ...baseObservation,
        observationKind: 'adverse-event',
        outcomeCategory: 'adverse-event-stop',
        instrumentCode: 'CTCAE-v5',
        codingSystem: 'CTCAE',
        codingCode: '10028813',
        scoreValue: null,
        scoreUnitUcum: null,
        severityGrade: 3,
      }).success,
    ).toBe(true);
    expect(treatmentObservationInputSchema.safeParse({ ...baseObservation, observedTimezone: 'Not/A_Zone' }).success).toBe(false);
  });
});
