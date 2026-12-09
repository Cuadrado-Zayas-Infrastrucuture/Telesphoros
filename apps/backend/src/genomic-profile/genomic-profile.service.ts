import { Inject, Injectable, Optional } from '@nestjs/common';
import type { GenomicProfileDto, GenomicProfileQuery } from '@telesphoros/shared-types';
import { BUNDLED_DRUG_LIST } from '@telesphoros/shared-types/drug-list-data';
import type { Principal } from '../auth/principal';
import { EvaluationsService } from '../lab-reports/evaluations.service';
import { GENE_MODIFIERS, type GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import { PatientMedicationsService } from '../patient-medications/patient-medications.service';
import { buildGenomicProfile } from './genomic-profile.builder';

/** At most this many pages of the evaluation list's largest size are read for one patient; beyond it the profile says it is capped. */
export const GENOMIC_PROFILE_MAX_PAGES = 10;

const DRUG_NAME_BY_RXCUI: ReadonlyMap<string, string> = new Map((BUNDLED_DRUG_LIST?.entries ?? []).map((entry) => [entry.rxcui, entry.displayName]));
const drugNameOf = (rxcui: string): string | null => DRUG_NAME_BY_RXCUI.get(rxcui) ?? null;
// Spec 039 D2: whether a code is a combination product, resolved from the same verified list the drug search serves.
const combinationOf = (rxcui: string): boolean => BUNDLED_DRUG_LIST?.entries.find((entry) => entry.rxcui === rxcui)?.tty === 'MIN';

/**
 * Spec 044 slice A. The only module that reads both a patient's medications and their stored results (the MD-6 boundary, D8): it reads, in
 * this order, the medications (which answers 404 for an unknown or foreign patient) and the current evaluations, then builds the profile.
 * It writes nothing and runs no engine (D6).
 */
@Injectable()
export class GenomicProfileService {
  constructor(
    private readonly evaluations: EvaluationsService,
    private readonly medications: PatientMedicationsService,
    /** Spec 045 N2: the signed gene modifier lists, or undefined while GENE_MODIFIERS_DIR is unset. */
    @Optional() @Inject(GENE_MODIFIERS) private readonly modifiers?: GeneModifierSet,
  ) {}

  async read(principal: Principal, patientId: string, query: GenomicProfileQuery): Promise<GenomicProfileDto> {
    const { items: medications } = await this.medications.read(principal, patientId, {});
    const { items: evaluations, capped } = await this.evaluations.currentForPatient(principal, patientId, GENOMIC_PROFILE_MAX_PAGES);
    const modifiers = this.modifiers;
    const modifiersOf = modifiers ? (rxcui: string) => modifiers.modifiersOf(rxcui) : undefined;
    return buildGenomicProfile({
      patientId,
      evaluations,
      medications,
      checkRxcui: query.rxcui,
      capped,
      modifiersOf,
      simulateAddRxcuis: query.addRxcui,
      simulateStopRxcuis: query.stopRxcui,
      drugNameOf,
      combinationOf,
    });
  }
}
