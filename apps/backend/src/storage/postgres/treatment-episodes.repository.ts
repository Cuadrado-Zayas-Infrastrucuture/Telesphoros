import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  TreatmentEpisodeDto,
  TreatmentEpisodeInput,
  TreatmentEpisodeList,
  TreatmentEpisodeQuery,
  TreatmentEpisodeSummary,
  TreatmentObservationDto,
  TreatmentObservationInput,
  TreatmentObservationList,
  TreatmentObservationQuery,
} from '@telesphoros/shared-types';
import type { PoolClient } from 'pg';
import { AppException } from '../../common/app-exception';
import { Database } from '../../db/database';
import { toLedgerError } from '../../ledger/ledger-types';
import { LedgerRecordsRepository } from '../ledger-records.repository';
import { TreatmentEpisodesRepository } from '../treatment-episodes.repository';

interface EpisodeRow {
  id: string;
  episode_id: string;
  patient_id: string;
  patient_label: string;
  version: number;
  current: boolean;
  medication_id: string;
  drug_rxcui: string;
  drug_name: string;
  evaluation_id: string | null;
  decision_id: string | null;
  status: TreatmentEpisodeDto['status'];
  started_on: string;
  ended_on: string | null;
  discontinuation_reason: TreatmentEpisodeDto['discontinuationReason'];
  dose_value: string | null;
  dose_unit_ucum: string | null;
  route: TreatmentEpisodeDto['route'];
  frequency: string;
  indication_system: TreatmentEpisodeDto['indicationSystem'];
  indication_code: string | null;
  indication_display: string | null;
  pgx_guided: boolean;
  source: TreatmentEpisodeDto['source'];
  note: string | null;
  note_redacted: boolean;
  observation_count: number;
  has_baseline: boolean;
  latest_outcome_category: TreatmentEpisodeDto['latestOutcomeCategory'];
  created_at: Date;
  created_by: string;
}

interface ObservationRow {
  id: string;
  episode_id: string;
  episode_version_id: string;
  patient_id: string;
  observation_kind: TreatmentObservationDto['observationKind'];
  observed_on: string;
  observed_timezone: string;
  outcome_category: TreatmentObservationDto['outcomeCategory'];
  instrument_code: TreatmentObservationDto['instrumentCode'];
  instrument_version: string | null;
  coding_system: TreatmentObservationDto['codingSystem'];
  coding_code: string | null;
  score_value: string | null;
  score_unit_ucum: string | null;
  severity_grade: number | null;
  adherence: TreatmentObservationDto['adherence'];
  source: TreatmentObservationDto['source'];
  note: string | null;
  note_redacted: boolean;
  created_at: Date;
  created_by: string;
}

const EPISODE_CTE = `WITH ranked AS (
  SELECT e.*, max(e.version) OVER (PARTITION BY e.episode_id) AS latest
  FROM treatment_episodes e
  WHERE e.tenant_id = $1
), obs_stats AS (
  SELECT o.episode_id,
    count(*)::int AS observation_count,
    bool_or(o.observation_kind = 'baseline') AS has_baseline,
    (array_agg(o.outcome_category ORDER BY o.observed_on DESC, o.seq DESC))[1] AS latest_outcome_category
  FROM treatment_observations o
  WHERE o.tenant_id = $1
  GROUP BY o.episode_id
), visible AS (
  SELECT e.id, e.episode_id, e.patient_id, p.label AS patient_label, e.version, e.version = e.latest AS current,
    e.medication_id, m.drug_rxcui, m.drug_name, e.evaluation_id, e.decision_id, e.status,
    e.started_on::text AS started_on, e.ended_on::text AS ended_on, e.discontinuation_reason,
    e.dose_value::text AS dose_value, e.dose_unit_ucum, e.route, e.frequency,
    e.indication_system, e.indication_code, e.indication_display, e.pgx_guided, e.source,
    n.body AS note, COALESCE(n.redacted_at IS NOT NULL, false) AS note_redacted,
    COALESCE(s.observation_count, 0)::int AS observation_count,
    COALESCE(s.has_baseline, false) AS has_baseline,
    s.latest_outcome_category,
    e.created_at, e.created_by
  FROM ranked e
  JOIN patients p ON p.id = e.patient_id AND p.tenant_id = e.tenant_id AND p.deleted_at IS NULL
  JOIN patient_medications m ON m.id = e.medication_id AND m.tenant_id = e.tenant_id
  LEFT JOIN event_notes n ON n.id = e.note_id AND n.tenant_id = e.tenant_id
  LEFT JOIN obs_stats s ON s.episode_id = e.episode_id
)`;

function episodeDto(row: EpisodeRow): TreatmentEpisodeDto {
  return {
    id: row.id,
    episodeId: row.episode_id,
    patientId: row.patient_id,
    patientLabel: row.patient_label,
    version: row.version,
    current: row.current,
    medicationId: row.medication_id,
    drugRxcui: row.drug_rxcui,
    drugName: row.drug_name,
    evaluationId: row.evaluation_id,
    decisionId: row.decision_id,
    status: row.status,
    startedOn: row.started_on,
    endedOn: row.ended_on,
    discontinuationReason: row.discontinuation_reason,
    doseValue: row.dose_value === null ? null : Number(row.dose_value),
    doseUnitUcum: row.dose_unit_ucum,
    route: row.route,
    frequency: row.frequency,
    indicationSystem: row.indication_system,
    indicationCode: row.indication_code,
    indicationDisplay: row.indication_display,
    pgxGuided: row.pgx_guided,
    source: row.source,
    note: row.note,
    noteRedacted: row.note_redacted,
    observationCount: row.observation_count,
    hasBaseline: row.has_baseline,
    latestOutcomeCategory: row.latest_outcome_category,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
  };
}

function observationDto(row: ObservationRow): TreatmentObservationDto {
  return {
    id: row.id,
    episodeId: row.episode_id,
    episodeVersionId: row.episode_version_id,
    patientId: row.patient_id,
    observationKind: row.observation_kind,
    observedOn: row.observed_on,
    observedTimezone: row.observed_timezone,
    outcomeCategory: row.outcome_category,
    instrumentCode: row.instrument_code,
    instrumentVersion: row.instrument_version,
    codingSystem: row.coding_system,
    codingCode: row.coding_code,
    scoreValue: row.score_value === null ? null : Number(row.score_value),
    scoreUnitUcum: row.score_unit_ucum,
    severityGrade: row.severity_grade,
    adherence: row.adherence,
    source: row.source,
    note: row.note,
    noteRedacted: row.note_redacted,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
  };
}

@Injectable()
export class PostgresTreatmentEpisodesRepository extends TreatmentEpisodesRepository {
  constructor(
    private readonly db: Database,
    private readonly ledger: LedgerRecordsRepository,
  ) {
    super();
  }

  summary(tenant: string): Promise<TreatmentEpisodeSummary> {
    return this.db.withTenant(tenant, async (client) => {
      // Explicit cohort denominators: distinct patients and distinct episodes (1 vote per logical episode).
      const result = await client.query<{
        as_of: Date;
        distinct_patients: number;
        distinct_episodes: number;
        pgx_guided_episodes: number;
        episodes_with_baseline: number;
        episodes_with_baseline_and_followup: number;
        adverse_event_episodes: number;
        severe_adverse_event_episodes: number;
        status_active: number;
        status_paused: number;
        status_completed: number;
        status_discontinued: number;
        out_improved: number;
        out_unchanged: number;
        out_worsened: number;
        out_adverse_event_stop: number;
        out_lack_of_efficacy_stop: number;
        out_completed: number;
        out_not_assessed: number;
        out_no_observation: number;
      }>(
        `WITH latest_episodes AS (
          SELECT DISTINCT ON (e.episode_id) e.episode_id, e.patient_id, e.status, e.pgx_guided
          FROM treatment_episodes e
          JOIN patients p ON p.id = e.patient_id AND p.tenant_id = e.tenant_id AND p.deleted_at IS NULL
          WHERE e.tenant_id = $1
          ORDER BY e.episode_id, e.version DESC
        ), episode_obs AS (
          SELECT o.episode_id,
            bool_or(o.observation_kind = 'baseline') AS has_baseline,
            bool_or(o.observation_kind IN ('follow-up', 'adverse-event', 'discontinuation')) AS has_post_baseline,
            bool_or(o.observation_kind = 'adverse-event') AS has_adverse_event,
            bool_or(o.severity_grade >= 3) AS has_severe_ae,
            (array_agg(o.outcome_category ORDER BY o.observed_on DESC, o.seq DESC))[1] AS latest_outcome
          FROM treatment_observations o
          WHERE o.tenant_id = $1
          GROUP BY o.episode_id
        )
        SELECT CURRENT_TIMESTAMP AS as_of,
          count(DISTINCT le.patient_id)::int AS distinct_patients,
          count(*)::int AS distinct_episodes,
          count(*) FILTER (WHERE le.pgx_guided)::int AS pgx_guided_episodes,
          count(*) FILTER (WHERE COALESCE(eo.has_baseline, false))::int AS episodes_with_baseline,
          count(*) FILTER (WHERE COALESCE(eo.has_baseline, false) AND COALESCE(eo.has_post_baseline, false))::int AS episodes_with_baseline_and_followup,
          count(*) FILTER (WHERE COALESCE(eo.has_adverse_event, false))::int AS adverse_event_episodes,
          count(*) FILTER (WHERE COALESCE(eo.has_severe_ae, false))::int AS severe_adverse_event_episodes,
          count(*) FILTER (WHERE le.status = 'active')::int AS status_active,
          count(*) FILTER (WHERE le.status = 'paused')::int AS status_paused,
          count(*) FILTER (WHERE le.status = 'completed')::int AS status_completed,
          count(*) FILTER (WHERE le.status = 'discontinued')::int AS status_discontinued,
          count(*) FILTER (WHERE eo.latest_outcome = 'improved')::int AS out_improved,
          count(*) FILTER (WHERE eo.latest_outcome = 'unchanged')::int AS out_unchanged,
          count(*) FILTER (WHERE eo.latest_outcome = 'worsened')::int AS out_worsened,
          count(*) FILTER (WHERE eo.latest_outcome = 'adverse-event-stop')::int AS out_adverse_event_stop,
          count(*) FILTER (WHERE eo.latest_outcome = 'lack-of-efficacy-stop')::int AS out_lack_of_efficacy_stop,
          count(*) FILTER (WHERE eo.latest_outcome = 'completed')::int AS out_completed,
          count(*) FILTER (WHERE eo.latest_outcome = 'not-assessed')::int AS out_not_assessed,
          count(*) FILTER (WHERE eo.latest_outcome IS NULL)::int AS out_no_observation
        FROM latest_episodes le
        LEFT JOIN episode_obs eo ON eo.episode_id = le.episode_id`,
        [tenant],
      );
      const r = result.rows[0]!;
      return {
        definition: 'treatment-episode-outcomes-v1',
        asOf: r.as_of.toISOString(),
        distinctPatients: r.distinct_patients,
        distinctEpisodes: r.distinct_episodes,
        pgxGuidedEpisodes: r.pgx_guided_episodes,
        episodesWithBaseline: r.episodes_with_baseline,
        episodesWithBaselineAndFollowup: r.episodes_with_baseline_and_followup,
        adverseEventEpisodes: r.adverse_event_episodes,
        severeAdverseEventEpisodes: r.severe_adverse_event_episodes,
        byStatus: {
          active: r.status_active,
          paused: r.status_paused,
          completed: r.status_completed,
          discontinued: r.status_discontinued,
        },
        byLatestOutcome: {
          improved: r.out_improved,
          unchanged: r.out_unchanged,
          worsened: r.out_worsened,
          adverseEventStop: r.out_adverse_event_stop,
          lackOfEfficacyStop: r.out_lack_of_efficacy_stop,
          completed: r.out_completed,
          notAssessed: r.out_not_assessed,
          noObservation: r.out_no_observation,
        },
      };
    });
  }

  listEpisodes(tenant: string, patientId: string, query: TreatmentEpisodeQuery): Promise<TreatmentEpisodeList> {
    return this.db.withTenant(tenant, async (client) => {
      const patientClause = query.scope === 'group' ? 'patient_id IN (SELECT patient_group_ids($1, $2))' : 'patient_id = $2';
      const { rows } = await client.query<EpisodeRow>(
        `${EPISODE_CTE}
        SELECT * FROM visible
        WHERE ${patientClause}
          AND (CASE WHEN $3::uuid IS NULL THEN current ELSE episode_id = $3 END)
        ORDER BY CASE WHEN $3::uuid IS NOT NULL THEN version END DESC, started_on DESC, created_at DESC, id
        LIMIT 21 OFFSET $4`,
        [tenant, patientId, query.episodeId ?? null, (query.page - 1) * 20],
      );
      return { items: rows.slice(0, 20).map(episodeDto), page: query.page, hasMore: rows.length > 20 };
    });
  }

  private async oneEpisode(client: PoolClient, tenant: string, id: string): Promise<TreatmentEpisodeDto> {
    const { rows } = await client.query<EpisodeRow>(`${EPISODE_CTE} SELECT * FROM visible WHERE id = $2`, [tenant, id]);
    if (!rows[0]) throw AppException.notFound('Treatment episode not found.');
    return episodeDto(rows[0]);
  }

  private async oneObservation(client: PoolClient, tenant: string, id: string): Promise<TreatmentObservationDto> {
    const { rows } = await client.query<ObservationRow>(
      `SELECT o.id, o.episode_id, o.episode_version_id, o.patient_id, o.observation_kind, o.observed_on::text AS observed_on,
        o.observed_timezone, o.outcome_category, o.instrument_code, o.instrument_version, o.coding_system, o.coding_code,
        o.score_value::text AS score_value, o.score_unit_ucum, o.severity_grade, o.adherence, o.source,
        n.body AS note, COALESCE(n.redacted_at IS NOT NULL, false) AS note_redacted, o.created_at, o.created_by
      FROM treatment_observations o
      LEFT JOIN event_notes n ON n.id = o.note_id AND n.tenant_id = o.tenant_id
      WHERE o.tenant_id = $1 AND o.id = $2`,
      [tenant, id],
    );
    if (!rows[0]) throw AppException.notFound('Treatment observation not found.');
    return observationDto(rows[0]);
  }

  async recordEpisode(tenant: string, actor: string, patientId: string, input: TreatmentEpisodeInput): Promise<TreatmentEpisodeDto> {
    const { requestId, ...data } = input;
    const hash = createHash('sha256')
      .update(JSON.stringify([patientId, data]))
      .digest('hex');
    try {
      return await this.db.withTenant(
        tenant,
        async (client) => {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('treatment-episode-request:' || $1 || ':' || $2 || ':' || $3, 0))", [tenant, actor, requestId]);
          const replay = await client.query<{ id: string; creation_request_hash: string }>(
            'SELECT id, creation_request_hash FROM treatment_episodes WHERE tenant_id = $1 AND created_by = $2 AND creation_request_id = $3',
            [tenant, actor, requestId],
          );
          if (replay.rows[0]) {
            if (replay.rows[0].creation_request_hash !== hash) {
              throw AppException.conflictBecause('request-id-reused', 'This save was already used for different treatment episode data.');
            }
            return this.oneEpisode(client, tenant, replay.rows[0].id);
          }

          const id = randomUUID();
          const event = randomUUID();
          let noteId: string | null = null;
          if (input.note !== null) {
            noteId = randomUUID();
            await client.query(
              "INSERT INTO event_notes (id, tenant_id, created_by, body, body_sha256) VALUES ($1, $2, $3, $4, encode(sha256(convert_to($4::text, 'UTF8')), 'hex'))",
              [noteId, tenant, actor, input.note],
            );
          }
          await client.query(
            `INSERT INTO treatment_episodes (
              id, tenant_id, created_by, ledger_event_id, patient_id, episode_id, version, medication_id, evaluation_id, decision_id,
              status, started_on, ended_on, discontinuation_reason, dose_value, dose_unit_ucum, route, frequency,
              indication_system, indication_code, indication_display, pgx_guided, source, note_id, creation_request_id, creation_request_hash
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
            [
              id,
              tenant,
              actor,
              event,
              patientId,
              input.episodeId ?? randomUUID(),
              (input.expectedVersion ?? 0) + 1,
              input.medicationId,
              input.evaluationId,
              input.decisionId,
              input.status,
              input.startedOn,
              input.endedOn,
              input.discontinuationReason,
              input.doseValue,
              input.doseUnitUcum,
              input.route,
              input.frequency,
              input.indicationSystem,
              input.indicationCode,
              input.indicationDisplay,
              input.pgxGuided,
              input.source,
              noteId,
              requestId,
              hash,
            ],
          );
          await this.ledger.appendRecordEvent(client, tenant, 'treatment_episodes', id, event);
          return this.oneEpisode(client, tenant, id);
        },
        { actor },
      );
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'TE001') throw AppException.conflictBecause('treatment-episode-changed', 'This treatment episode changed. Reload its current version before saving.');
      if (code === 'TE003') throw AppException.conflictBecause('patient-merged', 'Cannot record treatment episodes on a merged source chart.');
      if (code === 'TE002' || code === '23503' || code === '23514' || code === '22007' || code === '22008')
        throw AppException.validation([{ field: 'treatmentEpisode', message: 'Check the patient, medication, clinical links, dates and dosing fields.' }]);
      if (code === '42501') throw AppException.forbidden();
      throw toLedgerError(error);
    }
  }

  listObservations(tenant: string, patientId: string, episodeId: string, query: TreatmentObservationQuery): Promise<TreatmentObservationList> {
    return this.db.withTenant(tenant, async (client) => {
      const ep = await client.query<{ id: string }>(
        'SELECT id FROM treatment_episodes WHERE tenant_id = $1 AND patient_id IN (SELECT patient_group_ids($1, $2)) AND episode_id = $3 LIMIT 1',
        [tenant, patientId, episodeId],
      );
      if (!ep.rows[0]) throw AppException.notFound('Treatment episode not found.');

      const { rows } = await client.query<ObservationRow>(
        `SELECT o.id, o.episode_id, o.episode_version_id, o.patient_id, o.observation_kind, o.observed_on::text AS observed_on,
          o.observed_timezone, o.outcome_category, o.instrument_code, o.instrument_version, o.coding_system, o.coding_code,
          o.score_value::text AS score_value, o.score_unit_ucum, o.severity_grade, o.adherence, o.source,
          n.body AS note, COALESCE(n.redacted_at IS NOT NULL, false) AS note_redacted, o.created_at, o.created_by
        FROM treatment_observations o
        LEFT JOIN event_notes n ON n.id = o.note_id AND n.tenant_id = o.tenant_id
        WHERE o.tenant_id = $1 AND o.episode_id = $2 AND ($3::text IS NULL OR o.observation_kind = $3)
        ORDER BY o.observed_on DESC, o.seq DESC
        LIMIT 21 OFFSET $4`,
        [tenant, episodeId, query.kind ?? null, (query.page - 1) * 20],
      );
      return { items: rows.slice(0, 20).map(observationDto), page: query.page, hasMore: rows.length > 20 };
    });
  }

  async recordObservation(tenant: string, actor: string, patientId: string, episodeId: string, input: TreatmentObservationInput): Promise<TreatmentObservationDto> {
    const { requestId, ...data } = input;
    const hash = createHash('sha256')
      .update(JSON.stringify([patientId, episodeId, data]))
      .digest('hex');
    try {
      return await this.db.withTenant(
        tenant,
        async (client) => {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('treatment-observation-request:' || $1 || ':' || $2 || ':' || $3, 0))", [tenant, actor, requestId]);
          const replay = await client.query<{ id: string; creation_request_hash: string }>(
            'SELECT id, creation_request_hash FROM treatment_observations WHERE tenant_id = $1 AND created_by = $2 AND creation_request_id = $3',
            [tenant, actor, requestId],
          );
          if (replay.rows[0]) {
            if (replay.rows[0].creation_request_hash !== hash) {
              throw AppException.conflictBecause('request-id-reused', 'This save was already used for different treatment observation data.');
            }
            return this.oneObservation(client, tenant, replay.rows[0].id);
          }

          let episodeVersionId = input.episodeVersionId;
          if (!episodeVersionId) {
            const latest = await client.query<{ id: string }>(
              'SELECT id FROM treatment_episodes WHERE tenant_id = $1 AND patient_id = $2 AND episode_id = $3 ORDER BY version DESC LIMIT 1',
              [tenant, patientId, episodeId],
            );
            if (!latest.rows[0]) throw AppException.notFound('Treatment episode not found.');
            episodeVersionId = latest.rows[0].id;
          }

          const id = randomUUID();
          const event = randomUUID();
          let noteId: string | null = null;
          if (input.note !== null) {
            noteId = randomUUID();
            await client.query(
              "INSERT INTO event_notes (id, tenant_id, created_by, body, body_sha256) VALUES ($1, $2, $3, $4, encode(sha256(convert_to($4::text, 'UTF8')), 'hex'))",
              [noteId, tenant, actor, input.note],
            );
          }

          await client.query(
            `INSERT INTO treatment_observations (
              id, tenant_id, created_by, ledger_event_id, patient_id, episode_id, episode_version_id,
              observation_kind, observed_on, observed_timezone, outcome_category,
              instrument_code, instrument_version, coding_system, coding_code, score_value, score_unit_ucum,
              severity_grade, adherence, source, note_id, creation_request_id, creation_request_hash
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
            [
              id,
              tenant,
              actor,
              event,
              patientId,
              episodeId,
              episodeVersionId,
              input.observationKind,
              input.observedOn,
              input.observedTimezone,
              input.outcomeCategory,
              input.instrumentCode,
              input.instrumentVersion,
              input.codingSystem,
              input.codingCode,
              input.scoreValue,
              input.scoreUnitUcum,
              input.severityGrade,
              input.adherence,
              input.source,
              noteId,
              requestId,
              hash,
            ],
          );
          await this.ledger.appendRecordEvent(client, tenant, 'treatment_observations', id, event);
          return this.oneObservation(client, tenant, id);
        },
        { actor },
      );
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'TE003') throw AppException.conflictBecause('patient-merged', 'Cannot record treatment observations on a merged source chart.');
      if (code === 'TE002' || code === '23503' || code === '23514' || code === '22007' || code === '22008')
        throw AppException.validation([{ field: 'treatmentObservation', message: 'Check the episode, observation date, instrument coding and measurement fields.' }]);
      if (code === '42501') throw AppException.forbidden();
      throw toLedgerError(error);
    }
  }
}
