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
import { AppException } from '../common/app-exception';

export abstract class TreatmentEpisodesRepository {
  abstract summary(tenant: string): Promise<TreatmentEpisodeSummary>;
  abstract listEpisodes(tenant: string, patientId: string, query: TreatmentEpisodeQuery): Promise<TreatmentEpisodeList>;
  abstract recordEpisode(tenant: string, actor: string, patientId: string, input: TreatmentEpisodeInput): Promise<TreatmentEpisodeDto>;
  abstract listObservations(tenant: string, patientId: string, episodeId: string, query: TreatmentObservationQuery): Promise<TreatmentObservationList>;
  abstract recordObservation(tenant: string, actor: string, patientId: string, episodeId: string, input: TreatmentObservationInput): Promise<TreatmentObservationDto>;
}

@Injectable()
export class UnavailableTreatmentEpisodesRepository extends TreatmentEpisodesRepository {
  async summary(): Promise<TreatmentEpisodeSummary> {
    throw AppException.unavailable('Treatment episode summaries need the PostgreSQL store.');
  }
  async listEpisodes(): Promise<TreatmentEpisodeList> {
    throw AppException.unavailable('Treatment episodes need the PostgreSQL store.');
  }
  async recordEpisode(): Promise<TreatmentEpisodeDto> {
    throw AppException.unavailable('Treatment episodes need the PostgreSQL store.');
  }
  async listObservations(): Promise<TreatmentObservationList> {
    throw AppException.unavailable('Treatment observations need the PostgreSQL store.');
  }
  async recordObservation(): Promise<TreatmentObservationDto> {
    throw AppException.unavailable('Treatment observations need the PostgreSQL store.');
  }
}
