import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  PGX_CONTEXT_SENSORS,
  projectAiPgxContext,
  queryZoneKGrounding,
  verifyAgainstPgxContext,
  type ZoneKGroundingChunk,
} from '@telesphoros/ai-service';
import { CLINICAL_USE } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { GENE_MODIFIERS, type GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import { GenomicProfileService } from '../genomic-profile/genomic-profile.service';
import { LAB_KNOWLEDGE, SYNTHETIC_KNOWLEDGE } from '../lab-reports/evaluations.service';
import type { KnowledgeSet } from '../services/knowledge/knowledge-set';
import { buildZoneKGroundingChunks, mapGenomicProfileToAiPgxInput, normalizeRxcuiCurie } from './pgx-ai-context.mapper';
import type {
  PgxAiContextQuery,
  PgxAiContextResponse,
  VerifyPgxDraftBody,
  VerifyPgxDraftResponse,
  ZoneKGroundingQueryParams,
  ZoneKGroundingResponse,
} from './pgx-ai-context.schemas';

/**
 * Spec 061: Backend PGx AI Context Wiring.
 *
 * Bridges the backend's read-only `GenomicProfileService` (preserving the MD-6 boundary) and loaded
 * Zone K knowledge sets to `@telesphoros/ai-service`'s deterministic `projectAiPgxContext`, `P1`-`P5`
 * verification sensors, and zero-PHI Zone K grounding lookup.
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

  async verifyDraftForPatient(principal: Principal, patientId: string, body: VerifyPgxDraftBody): Promise<VerifyPgxDraftResponse> {
    const assembled = await this.assembleForPatient(principal, patientId, { rxcui: body.rxcui });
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

    const holds = verifyAgainstPgxContext(body.draftText, assembled.context);
    return {
      patientId,
      clinicalUse: CLINICAL_USE,
      contextStatus: 'ready',
      contextDigest: assembled.context.contextDigest,
      passed: holds.length === 0,
      sensorsEvaluated: [...PGX_CONTEXT_SENSORS],
      holds,
      holdReasons: [],
    };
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
