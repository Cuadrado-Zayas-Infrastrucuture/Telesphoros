import {
  TREATMENT_EPISODE_WRITES_PAUSED,
  treatmentEpisodeAvailabilitySchema,
  treatmentEpisodeDtoSchema,
  treatmentEpisodeInputSchema,
  treatmentEpisodeListSchema,
  treatmentEpisodeSummarySchema,
  treatmentObservationDtoSchema,
  treatmentObservationInputSchema,
  treatmentObservationListSchema,
  type TreatmentEpisodeDto,
  type TreatmentEpisodeInput,
  type TreatmentObservationDto,
  type TreatmentObservationInput,
} from '@telesphoros/shared-types';
import { NotSignedInError, SessionEndedError } from '@/auth/AuthProvider';
import { SubmitError, type ApiFetch } from './api';

export const TREATMENT_EPISODES_PAUSED_MESSAGE = 'Treatment episode recording is not available in this environment. Episodes already recorded stay readable.';

export type TreatmentEpisodeRecording = 'enabled' | 'paused' | 'unknown';

export const EPISODE_STATUS_LABELS: Record<TreatmentEpisodeDto['status'], string> = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  discontinued: 'Discontinued',
};

export const ROUTE_LABELS: Record<TreatmentEpisodeDto['route'], string> = {
  oral: 'Oral',
  sublingual: 'Sublingual',
  intravenous: 'Intravenous',
  intramuscular: 'Intramuscular',
  subcutaneous: 'Subcutaneous',
  transdermal: 'Transdermal',
  topical: 'Topical',
  inhaled: 'Inhaled',
  rectal: 'Rectal',
  other: 'Other',
};

export const DISCONTINUATION_REASON_LABELS: Record<NonNullable<TreatmentEpisodeDto['discontinuationReason']>, string> = {
  'adverse-event': 'Adverse event',
  'lack-of-efficacy': 'Lack of efficacy',
  'completed-course': 'Completed course',
  'pgx-guided-switch': 'PGx-guided switch',
  'patient-preference': 'Patient preference',
  other: 'Other',
};

export const EPISODE_SOURCE_LABELS: Record<TreatmentEpisodeDto['source'], string> = {
  'clinician-entered': 'Clinician-entered',
  'patient-reported': 'Patient-reported',
};

export const OBSERVATION_KIND_LABELS: Record<TreatmentObservationDto['observationKind'], string> = {
  baseline: 'Baseline',
  'follow-up': 'Follow-up',
  'adverse-event': 'Adverse event',
  discontinuation: 'Discontinuation',
};

export const OUTCOME_CATEGORY_LABELS: Record<TreatmentObservationDto['outcomeCategory'], string> = {
  improved: 'Improved',
  unchanged: 'Unchanged',
  worsened: 'Worsened',
  'adverse-event-stop': 'Stopped — adverse event',
  'lack-of-efficacy-stop': 'Stopped — lack of efficacy',
  completed: 'Completed',
  'not-assessed': 'Not assessed',
};

export const INSTRUMENT_LABELS: Record<NonNullable<TreatmentObservationDto['instrumentCode']>, string> = {
  'PHQ-9': 'PHQ-9',
  'GAD-7': 'GAD-7',
  'NRS-pain': 'NRS pain (0–10)',
  INR: 'INR',
  'BP-systolic': 'Systolic blood pressure',
  'BP-diastolic': 'Diastolic blood pressure',
  'CTCAE-v5': 'CTCAE v5',
  'custom-coded': 'Custom coded instrument',
};

export const INSTRUMENT_DEFAULT_UNITS: Partial<Record<NonNullable<TreatmentObservationDto['instrumentCode']>, string>> = {
  'PHQ-9': '{score}',
  'GAD-7': '{score}',
  'NRS-pain': '{score}',
  INR: '{INR}',
  'BP-systolic': 'mm[Hg]',
  'BP-diastolic': 'mm[Hg]',
  'CTCAE-v5': '{grade}',
};

export const ADHERENCE_LABELS: Record<TreatmentObservationDto['adherence'], string> = {
  'taking-reported': 'Taking as reported',
  'partially-taking-reported': 'Partially taking as reported',
  'not-taking-reported': 'Not taking as reported',
  'not-assessed': 'Not assessed',
};

export const OBSERVATION_SOURCE_LABELS: Record<TreatmentObservationDto['source'], string> = {
  'clinician-assessed': 'Clinician-assessed',
  'patient-reported': 'Patient-reported',
};

export async function readTreatmentEpisodeAvailability(apiFetch: ApiFetch, signal?: AbortSignal): Promise<TreatmentEpisodeRecording> {
  try {
    const response = await apiFetch('/api/v1/treatment-episodes/availability', { signal });
    if (!response.ok) {
      await response.body?.cancel();
      return 'unknown';
    }
    const parsed = treatmentEpisodeAvailabilitySchema.safeParse(await response.json());
    return parsed.success ? parsed.data.recording : 'unknown';
  } catch (error) {
    if (error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    return 'unknown';
  }
}

export async function readTreatmentEpisodes(
  apiFetch: ApiFetch,
  patientId: string,
  options: { page?: number; episodeId?: string; scope?: 'chart' | 'group' } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(options.page ?? 1) });
  if (options.episodeId) params.set('episodeId', options.episodeId);
  if (options.scope) params.set('scope', options.scope);
  try {
    const response = await apiFetch(`/api/v1/patients/${encodeURIComponent(patientId)}/treatment-episodes?${params.toString()}`, { signal });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SubmitError('Treatment episodes could not be loaded. Please retry.', response.status);
    }
    return treatmentEpisodeListSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError('Treatment episodes could not be loaded. Please retry.');
  }
}

export async function recordTreatmentEpisode(apiFetch: ApiFetch, patientId: string, input: TreatmentEpisodeInput) {
  const checked = treatmentEpisodeInputSchema.safeParse(input);
  if (!checked.success) throw new SubmitError(checked.error.issues[0]?.message ?? 'Check the treatment episode fields.');
  try {
    const response = await apiFetch(`/api/v1/patients/${encodeURIComponent(patientId)}/treatment-episodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(checked.data),
    });
    if (response.ok) return treatmentEpisodeDtoSchema.parse(await response.json());
    if (response.status === 503) {
      let reason: unknown;
      try {
        reason = (await response.json())?.error?.details?.[0]?.reason;
      } catch {
        /* fixed fallback below */
      }
      if (reason === TREATMENT_EPISODE_WRITES_PAUSED) throw new SubmitError(`${TREATMENT_EPISODES_PAUSED_MESSAGE} Your draft is kept on this page.`, 503);
      throw new SubmitError('Treatment episode recording is unavailable. Your draft is kept; retry later.', 503);
    }
    await response.body?.cancel();
    if (response.status === 409) {
      throw new SubmitError('This treatment episode changed or this chart was merged. Cancel and reload before saving.', 409);
    }
    if (response.status === 403) throw new SubmitError('Your role cannot record treatment episodes.', 403);
    if (response.status === 400 || response.status === 422) {
      throw new SubmitError('Check the medication, dates, dose, frequency and status fields. Your draft is kept.', response.status);
    }
    throw new SubmitError('The treatment episode could not be saved. Your draft is kept; please retry.', response.status);
  } catch (error) {
    if (error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError('The treatment episode could not be saved. Your draft is kept; check your connection and retry.');
  }
}

export async function readTreatmentObservations(
  apiFetch: ApiFetch,
  patientId: string,
  episodeId: string,
  options: { page?: number; kind?: TreatmentObservationDto['observationKind'] } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(options.page ?? 1) });
  if (options.kind) params.set('kind', options.kind);
  try {
    const response = await apiFetch(`/api/v1/patients/${encodeURIComponent(patientId)}/treatment-episodes/${encodeURIComponent(episodeId)}/observations?${params.toString()}`, {
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SubmitError('Observations could not be loaded. Please retry.', response.status);
    }
    return treatmentObservationListSchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError('Observations could not be loaded. Please retry.');
  }
}

export async function recordTreatmentObservation(apiFetch: ApiFetch, patientId: string, episodeId: string, input: TreatmentObservationInput) {
  const checked = treatmentObservationInputSchema.safeParse(input);
  if (!checked.success) throw new SubmitError(checked.error.issues[0]?.message ?? 'Check the observation fields.');
  try {
    const response = await apiFetch(`/api/v1/patients/${encodeURIComponent(patientId)}/treatment-episodes/${encodeURIComponent(episodeId)}/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(checked.data),
    });
    if (response.ok) return treatmentObservationDtoSchema.parse(await response.json());
    if (response.status === 503) {
      let reason: unknown;
      try {
        reason = (await response.json())?.error?.details?.[0]?.reason;
      } catch {
        /* fixed fallback below */
      }
      if (reason === TREATMENT_EPISODE_WRITES_PAUSED) throw new SubmitError(`${TREATMENT_EPISODES_PAUSED_MESSAGE} Your draft is kept on this page.`, 503);
      throw new SubmitError('Observation recording is unavailable. Your draft is kept; retry later.', 503);
    }
    await response.body?.cancel();
    if (response.status === 409) throw new SubmitError('This treatment episode changed or this chart was merged. Cancel and reload before saving.', 409);
    if (response.status === 403) throw new SubmitError('Your role cannot record treatment observations.', 403);
    if (response.status === 400 || response.status === 422) {
      throw new SubmitError('Check the observation date, instrument, score unit and severity fields. Your draft is kept.', response.status);
    }
    throw new SubmitError('The observation could not be saved. Your draft is kept; please retry.', response.status);
  } catch (error) {
    if (error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError('The observation could not be saved. Your draft is kept; check your connection and retry.');
  }
}

export async function readTreatmentEpisodeSummary(apiFetch: ApiFetch, signal?: AbortSignal) {
  try {
    const response = await apiFetch('/api/v1/treatment-episodes/summary', { signal });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SubmitError('Treatment episode summary could not be loaded.', response.status);
    }
    return treatmentEpisodeSummarySchema.parse(await response.json());
  } catch (error) {
    if (signal?.aborted || error instanceof SubmitError || error instanceof SessionEndedError || error instanceof NotSignedInError) throw error;
    throw new SubmitError('Treatment episode summary could not be loaded.');
  }
}

const changed = new EventTarget();
export function announceTreatmentEpisodesChanged() {
  changed.dispatchEvent(new Event('changed'));
}
export function onTreatmentEpisodesChanged(listener: () => void) {
  changed.addEventListener('changed', listener);
  return () => changed.removeEventListener('changed', listener);
}
