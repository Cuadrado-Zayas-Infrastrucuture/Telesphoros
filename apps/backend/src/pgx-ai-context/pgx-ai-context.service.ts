import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  DRAFT_SENSORS,
  draftTextOf,
  PGX_CONTEXT_SENSORS,
  projectAiPgxContext,
  queryZoneKGrounding,
  verifyAgainstPgxContext,
  verifyDraftStatements,
  type ZoneKGroundingChunk,
} from '@telesphoros/ai-service';
import { CLINICAL_USE, type GenomicProfileDto } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { GENE_MODIFIERS, type GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import { GenomicProfileService } from '../genomic-profile/genomic-profile.service';
import { LAB_KNOWLEDGE, SYNTHETIC_KNOWLEDGE } from '../lab-reports/evaluations.service';
import type { KnowledgeSet } from '../services/knowledge/knowledge-set';
import { buildZoneKGroundingChunks, mapDraftResult, mapGenomicProfileToAiPgxInput, normalizeRxcuiCurie } from './pgx-ai-context.mapper';
import type {
  PgxAiContextQuery,
  PgxAiContextResponse,
  VerifyPgxDraftBody,
  VerifyPgxDraftResponse,
  ZoneKGroundingQueryParams,
  ZoneKGroundingResponse,
} from './pgx-ai-context.schemas';

/**
 * Spec 065: Backend PGx AI Context Wiring.
 *
 * Bridges the backend's read-only `GenomicProfileService` (preserving the MD-6 boundary) and loaded
 * Zone K knowledge sets to `@telesphoros/ai-service`'s deterministic `projectAiPgxContext`, `P1`-`P5`
 * verification sensors, the `S1`-`S6` statement sensors (spec 003), and zero-PHI Zone K grounding lookup.
 *
 * Executes zero LLM calls, constructs zero model clients, and never reads or alters the clinical hold.
 */
@Injectable()
export class PgxAiContextService {
  private readonly knowledge: KnowledgeSet | undefined;
  private readonly groundingChunks: readonly ZoneKGroundingChunk[];

  constructor(
    private readonly genomicProfile: GenomicProfileService,
    @Optional() @Inject(LAB_KNOWLEDGE) labKnowledge?: KnowledgeSet,
    @Optional() @Inject(SYNTHETIC_KNOWLEDGE) syntheticKnowledge?: KnowledgeSet,
    @Optional() @Inject(GENE_MODIFIERS) modifiers?: GeneModifierSet,
  ) {
    this.knowledge = labKnowledge ?? syntheticKnowledge;
    this.groundingChunks = Object.freeze(buildZoneKGroundingChunks(this.knowledge, modifiers));
  }

  async assembleForPatient(principal: Principal, patientId: string, query: PgxAiContextQuery): Promise<PgxAiContextResponse> {
    const profile = await this.genomicProfile.read(principal, patientId, { rxcui: query.rxcui });
    return this.assembleFromProfile(profile, patientId);
  }

  private assembleFromProfile(profile: GenomicProfileDto, patientId: string): PgxAiContextResponse {
    const mapped = mapGenomicProfileToAiPgxInput(profile, this.knowledge);

    if (!mapped.ok) {
      return {
        patientId,
        clinicalUse: CLINICAL_USE,
        status: 'held',
        holdReasons: mapped.holdReasons,
        context: null,
        groundingChunkCount: this.groundingChunks.length,
      };
    }

    const context = projectAiPgxContext(mapped.input);
    return {
      patientId,
      clinicalUse: CLINICAL_USE,
      status: 'ready',
      holdReasons: [],
      context,
      groundingChunkCount: this.groundingChunks.length,
    };
  }

  /**
   * Checks a draft with both sets, P1-P5 and S1-S6, against one read of the profile. `passed` needs every check to have run and none to hold; a draft
   * without labelled statements, or whose result cannot be checked, is never passed. A pass is not an approval: a pharmacist approves every draft.
   */
  async verifyDraftForPatient(principal: Principal, patientId: string, body: VerifyPgxDraftBody): Promise<VerifyPgxDraftResponse> {
    const profile = await this.genomicProfile.read(principal, patientId, { rxcui: body.rxcui });
    const assembled = this.assembleFromProfile(profile, patientId);
    if (assembled.status !== 'ready' || !assembled.context) {
      return {
        patientId,
        clinicalUse: CLINICAL_USE,
        contextStatus: 'held',
        contextDigest: null,
        passed: false,
        sensorsEvaluated: [],
        holds: [],
        holdReasons: assembled.holdReasons,
      };
    }

    const base: Pick<VerifyPgxDraftResponse, 'patientId' | 'clinicalUse' | 'contextStatus' | 'contextDigest'> = {
      patientId,
      clinicalUse: CLINICAL_USE,
      contextStatus: 'ready',
      contextDigest: assembled.context.contextDigest,
    };
    const contextOnly = (holdReason: string): VerifyPgxDraftResponse => ({
      ...base,
      passed: false,
      sensorsEvaluated: [...PGX_CONTEXT_SENSORS],
      holds: verifyAgainstPgxContext(body.draftText, assembled.context!),
      holdReasons: [holdReason],
    });

    if (!body.statements) return contextOnly('draft-statements-required');
    if (!body.rxcui) return contextOnly('draft-drug-required');
    const draft = { statements: body.statements };
    if (draftTextOf(draft) !== body.draftText) return contextOnly('draft-text-differs-from-statements');
    const mapped = mapDraftResult(profile, this.knowledge, body.rxcui);
    if (!mapped.ok) return contextOnly(mapped.holdReason);

    const holds = verifyDraftStatements(draft, mapped.result, assembled.context);
    return { ...base, passed: holds.length === 0, sensorsEvaluated: [...DRAFT_SENSORS], holds, holdReasons: [] };
  }

  searchZoneKGrounding(query: ZoneKGroundingQueryParams): ZoneKGroundingResponse {
    const normalizedRxcui = normalizeRxcuiCurie(query.rxcui) ?? undefined;
    const hits = queryZoneKGrounding(this.groundingChunks, {
      gene: query.gene,
      drug: query.drug,
      rxcui: normalizedRxcui,
      textQuery: query.textQuery,
      limit: query.limit,
    });

    return {
      clinicalUse: CLINICAL_USE,
      knowledgeSetId: this.knowledge?.id ?? null,
      totalIndexedChunks: this.groundingChunks.length,
      hits,
    };
  }
}
