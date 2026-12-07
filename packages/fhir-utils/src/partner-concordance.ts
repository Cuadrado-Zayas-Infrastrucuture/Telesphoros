import { z } from 'zod';
import { ALLOWLISTED_PGX_GENES } from './terminology';

const allowlistedGeneSymbol = z.enum(ALLOWLISTED_PGX_GENES.map((g) => g.symbol) as [string, ...string[]]);

export const getRmReferenceCaseSchema = z.strictObject({
  /** Synthetic or Coriell GeT-RM sample archetype identifier (never real PHI). */
  sampleId: z.string().regex(/^[A-Za-z0-9._:-]{2,64}$/),
  gene: allowlistedGeneSymbol,
  consensusDiplotype: z.string().min(1).max(80),
  acceptableEquivalents: z.array(z.string().min(1).max(80)).optional(),
  expectedCopyNumber: z.number().int().min(0).max(20).nullable().optional(),
  structuralHybridTag: z.enum(['*36+*10', '*68+*4', '*13', '*5', 'duplication', 'none']).default('none'),
  ampTier: z.enum(['Tier 1', 'Tier 2', 'Beyond Tier 2']).default('Tier 1'),
});
export type GetRmReferenceCase = z.infer<typeof getRmReferenceCaseSchema>;

export const vendorAdapterObservationSchema = z.strictObject({
  sampleId: z.string().regex(/^[A-Za-z0-9._:-]{2,64}$/),
  vendor: z.enum(['thermo-fisher', 'illumina', 'agenabio', 'other']),
  platform: z.string().min(1).max(120),
  gene: allowlistedGeneSymbol,
  analyticalState: z.enum(['resolved', 'no-call', 'ambiguous', 'not-tested']),
  calledDiplotype: z.string().min(1).max(80).nullable(),
  candidateDiplotypes: z.array(z.string().min(1).max(80)).max(20).optional(),
  copyNumber: z.number().int().min(0).max(20).nullable().optional(),
  referenceCertainty: z.enum(['confirmed-reference', 'assumed-reference-not-assayed', 'confirmed-variant', 'confirmed-variant-unphased-cnv', 'no-call']).optional(),
});
export type VendorAdapterObservation = z.infer<typeof vendorAdapterObservationSchema>;

export type ConcordanceCaseOutcome = 'exact-match' | 'candidate-set-match' | 'false-negative-assumed-ref' | 'structural-hybrid-miss' | 'no-call' | 'discordant';

export interface ConcordanceCaseResult {
  readonly sampleId: string;
  readonly gene: string;
  readonly consensusDiplotype: string;
  readonly outcome: ConcordanceCaseOutcome;
  readonly detail: string;
}

export interface GetRmConcordanceReport {
  readonly totalCases: number;
  readonly exactMatchCount: number;
  readonly equivalentCandidateMatchCount: number;
  readonly falseNegativeAssumedRefCount: number;
  readonly structuralHybridMissCount: number;
  readonly noCallCount: number;
  readonly discordantCount: number;
  readonly partnerReadinessGate: 'PASS' | 'FAIL';
  readonly caseResults: readonly ConcordanceCaseResult[];
}

function canonicalizeDiplotype(value: string): string {
  const parts = value
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length !== 2) return value.trim();
  return [...parts].sort().join('/');
}

function isHomozygousRef(diplotype: string | null): boolean {
  if (!diplotype) return false;
  return canonicalizeDiplotype(diplotype) === '*1/*1';
}

/**
 * Pure, deterministic Coriell GeT-RM concordance evaluator for partner adapters
 * (Thermo Fisher AlleleTyper/CopyCaller, Illumina DRAGEN/Cyrius, etc.).
 *
 * Fails the readiness gate (`FAIL`) if any case is discordant, silently produces
 * an assumed `*1/*1` false negative on a variant reference line, or misses a
 * CYP2D6 structural hybrid.
 */
export function evaluateGetRmConcordance(referenceCases: readonly GetRmReferenceCase[], observations: readonly VendorAdapterObservation[]): GetRmConcordanceReport {
  const obsByKey = new Map<string, VendorAdapterObservation>();
  for (const obs of observations) {
    obsByKey.set(`${obs.sampleId}::${obs.gene}`, obs);
  }

  let exactMatchCount = 0;
  let equivalentCandidateMatchCount = 0;
  let falseNegativeAssumedRefCount = 0;
  let structuralHybridMissCount = 0;
  let noCallCount = 0;
  let discordantCount = 0;
  const caseResults: ConcordanceCaseResult[] = [];

  for (const ref of referenceCases) {
    const obs = obsByKey.get(`${ref.sampleId}::${ref.gene}`);
    if (!obs || obs.analyticalState === 'no-call' || obs.analyticalState === 'not-tested') {
      noCallCount += 1;
      caseResults.push({
        sampleId: ref.sampleId,
        gene: ref.gene,
        consensusDiplotype: ref.consensusDiplotype,
        outcome: 'no-call',
        detail: obs ? `Adapter returned ${obs.analyticalState}.` : 'Missing observation for reference case.',
      });
      continue;
    }

    const acceptedSet = new Set<string>([canonicalizeDiplotype(ref.consensusDiplotype), ...(ref.acceptableEquivalents ?? []).map(canonicalizeDiplotype)]);

    if (obs.analyticalState === 'resolved' && obs.calledDiplotype) {
      const calledNorm = canonicalizeDiplotype(obs.calledDiplotype);
      const copyMatches =
        ref.expectedCopyNumber === undefined ||
        ref.expectedCopyNumber === null ||
        obs.copyNumber === undefined ||
        obs.copyNumber === null ||
        obs.copyNumber === ref.expectedCopyNumber;

      if (acceptedSet.has(calledNorm) && copyMatches) {
        exactMatchCount += 1;
        caseResults.push({
          sampleId: ref.sampleId,
          gene: ref.gene,
          consensusDiplotype: ref.consensusDiplotype,
          outcome: 'exact-match',
          detail: `Exact consensus match (${obs.calledDiplotype}).`,
        });
        continue;
      }

      if (ref.structuralHybridTag !== 'none') {
        structuralHybridMissCount += 1;
        caseResults.push({
          sampleId: ref.sampleId,
          gene: ref.gene,
          consensusDiplotype: ref.consensusDiplotype,
          outcome: 'structural-hybrid-miss',
          detail: `Missed structural hybrid ${ref.structuralHybridTag}: expected ${ref.consensusDiplotype}, called ${obs.calledDiplotype}.`,
        });
        continue;
      }

      if (isHomozygousRef(obs.calledDiplotype) && !acceptedSet.has('*1/*1')) {
        falseNegativeAssumedRefCount += 1;
        caseResults.push({
          sampleId: ref.sampleId,
          gene: ref.gene,
          consensusDiplotype: ref.consensusDiplotype,
          outcome: 'false-negative-assumed-ref',
          detail: `Silent *1/*1 false negative (certainty: ${obs.referenceCertainty ?? 'unspecified'}) on consensus ${ref.consensusDiplotype}.`,
        });
        continue;
      }

      discordantCount += 1;
      caseResults.push({
        sampleId: ref.sampleId,
        gene: ref.gene,
        consensusDiplotype: ref.consensusDiplotype,
        outcome: 'discordant',
        detail: `Discordant call: expected ${ref.consensusDiplotype}, called ${obs.calledDiplotype}.`,
      });
      continue;
    }

    if (obs.analyticalState === 'ambiguous' && obs.candidateDiplotypes && obs.candidateDiplotypes.length > 0) {
      const normalizedCandidates = obs.candidateDiplotypes.map(canonicalizeDiplotype);
      const containsConsensus = normalizedCandidates.some((c) => acceptedSet.has(c));
      if (containsConsensus) {
        equivalentCandidateMatchCount += 1;
        caseResults.push({
          sampleId: ref.sampleId,
          gene: ref.gene,
          consensusDiplotype: ref.consensusDiplotype,
          outcome: 'candidate-set-match',
          detail: `Consensus contained in unphased candidate set (${obs.candidateDiplotypes.join(', ')}).`,
        });
      } else if (ref.structuralHybridTag !== 'none') {
        structuralHybridMissCount += 1;
        caseResults.push({
          sampleId: ref.sampleId,
          gene: ref.gene,
          consensusDiplotype: ref.consensusDiplotype,
          outcome: 'structural-hybrid-miss',
          detail: `Candidate set (${obs.candidateDiplotypes.join(', ')}) omitted structural hybrid ${ref.consensusDiplotype}.`,
        });
      } else {
        discordantCount += 1;
        caseResults.push({
          sampleId: ref.sampleId,
          gene: ref.gene,
          consensusDiplotype: ref.consensusDiplotype,
          outcome: 'discordant',
          detail: `Candidate set (${obs.candidateDiplotypes.join(', ')}) omitted consensus ${ref.consensusDiplotype}.`,
        });
      }
      continue;
    }

    discordantCount += 1;
    caseResults.push({
      sampleId: ref.sampleId,
      gene: ref.gene,
      consensusDiplotype: ref.consensusDiplotype,
      outcome: 'discordant',
      detail: 'Unresolvable observation payload.',
    });
  }

  const partnerReadinessGate = discordantCount === 0 && falseNegativeAssumedRefCount === 0 && structuralHybridMissCount === 0 ? 'PASS' : 'FAIL';

  return {
    totalCases: referenceCases.length,
    exactMatchCount,
    equivalentCandidateMatchCount,
    falseNegativeAssumedRefCount,
    structuralHybridMissCount,
    noCallCount,
    discordantCount,
    partnerReadinessGate,
    caseResults,
  };
}
