import {
  draftResultSchema,
  type ActiveMedicationContext,
  type AiPgxContextInput,
  type DraftResult,
  type DrugAssessmentContext,
  type GeneFindingContext,
  type PhenoconversionNoticeContext,
  type ZoneKGroundingChunk,
} from '@telesphoros/ai-service';
import type { GuidelineFile } from '@telesphoros/cpic-schema';
import { resolveAllowlistedGene } from '@telesphoros/fhir-utils';
import type { ContextNotice, GenomicCheck, GenomicCheckResult, GenomicGene, GenomicProfileDto } from '@telesphoros/shared-types';
import type { GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import type { KnowledgeSet } from '../services/knowledge/knowledge-set';

const RXCUI_DIGITS_RE = /^[0-9]{1,10}$/;
const HGNC_ID_RE = /^HGNC:[0-9]{1,7}$/;
const GENE_SYMBOL_RE = /^[A-Z][A-Za-z0-9-]{1,19}$/;

export type MapAiPgxContextResult = { ok: true; input: AiPgxContextInput; holdReasons: [] } | { ok: false; input: null; holdReasons: string[] };

function truncateText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 3)}...`;
}

export function normalizeRxcuiCurie(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const digits = trimmed.startsWith('rxcui:') ? trimmed.slice('rxcui:'.length) : trimmed;
  if (!RXCUI_DIGITS_RE.test(digits)) return null;
  return `rxcui:${digits}`;
}

function resolveHgncId(gene: string, knowledge: KnowledgeSet): string | null {
  const fromMap = knowledge.allGeneMaps().find((map) => map.gene === gene)?.hgncId;
  if (fromMap && HGNC_ID_RE.test(fromMap)) return fromMap;
  const allowlisted = resolveAllowlistedGene(gene);
  if (allowlisted && HGNC_ID_RE.test(allowlisted.hgncId)) return allowlisted.hgncId;
  return null;
}

function mapNoticeEffect(notice: ContextNotice): PhenoconversionNoticeContext['effect'] {
  if (notice.effect === 'inhibitor') {
    return notice.strength === 'strong' ? 'strong-inhibitor' : 'moderate-inhibitor';
  }
  return notice.strength === 'strong' ? 'strong-inducer' : 'moderate-inducer';
}

function formatNoticeCitation(notice: ContextNotice): string {
  const rowPart = notice.source.row ? ` row ${notice.source.row}` : '';
  return truncateText(`${notice.source.source} ${notice.source.sourceVersion} ${notice.source.table}${rowPart}`, 160);
}

function mapPhenoconversionNotices(notices: readonly ContextNotice[] | undefined): PhenoconversionNoticeContext[] {
  if (!notices || notices.length === 0) return [];
  const mapped: PhenoconversionNoticeContext[] = [];
  for (const notice of notices) {
    if (mapped.length >= 8) break;
    const modifierRxcui = normalizeRxcuiCurie(notice.medication.rxcui);
    if (!modifierRxcui) continue;
    mapped.push({
      modifierDrug: truncateText(notice.medication.name, 80),
      modifierRxcui,
      effect: mapNoticeEffect(notice),
      adjustedPhenotype: 'Phenoconversion review required (genotype unchanged)',
      citationLocator: formatNoticeCitation(notice),
    });
  }
  return mapped;
}

function parseFiniteActivityScore(raw: string | null): number | null {
  if (raw === null) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 20) return null;
  return parsed;
}

function buildAssayLimitations(profile: GenomicProfileDto): string[] {
  const limitations: string[] = ['Stored evaluation summary only; raw assay allele-coverage manifest is not attached to the genomic profile.'];
  if (profile.capped) {
    limitations.push('Stored evaluation history reached the profile page cap; older evaluations may not be represented.');
  }
  if (profile.awaitingLinkReview.length > 0) {
    limitations.push('One or more evaluations are awaiting second-person patient link verification and are excluded.');
  }
  return limitations;
}

function mapResolvedGene(gene: GenomicGene, knowledge: KnowledgeSet, limitations: readonly string[]): GeneFindingContext | null {
  if (gene.status !== 'resolved') return null;
  if (!GENE_SYMBOL_RE.test(gene.gene)) return null;
  const hgncId = resolveHgncId(gene.gene, knowledge);
  if (!hgncId) return null;

  const primary = gene.sources[0];
  if (!primary) return null;

  const phenotype = primary.phenotype?.trim() || 'Not resolved';
  const diplotype = primary.diplotype?.trim() || phenotype;

  const phenoconversionNotices = mapPhenoconversionNotices(gene.contextNotices);
  const effectivePhenotype = phenoconversionNotices.length > 0 ? `${phenotype} (phenoconversion review)` : phenotype;

  return {
    gene: gene.gene,
    hgncId,
    reportedDiplotype: truncateText(diplotype, 80),
    copyNumber: null,
    activityScore: parseFiniteActivityScore(primary.activityScore),
    genotypePhenotype: truncateText(phenotype, 80),
    effectivePhenotype: truncateText(effectivePhenotype, 80),
    phenoconversionNotices,
    assayMethod: 'Stored clinical evaluation (assay method not separately reported)',
    assayLimitations: [...limitations],
    sourceRef: truncateText(`evaluation:${primary.evaluationId}/report:${primary.reportId}`, 160),
  };
}

function normalizeStrength(raw: string | null): DrugAssessmentContext['strength'] {
  if (!raw) return 'No recommendation';
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'strong') return 'Strong';
  if (lowered === 'moderate') return 'Moderate';
  if (lowered === 'optional') return 'Optional';
  return 'No recommendation';
}

function normalizeOutcome(word: GenomicCheck['word'], result: GenomicCheckResult): DrugAssessmentContext['outcome'] {
  const outcome = result.outcome.trim().toLowerCase();
  if (outcome === 'shown' || outcome === 'show' || outcome === 'recommendation') return 'shown';
  if (outcome === 'no-recommendation' || word === 'no-recommendation') return 'no-recommendation';
  if (word === 'review' && result.recommendationText && result.recommendationText.trim().length > 0) return 'shown';
  return 'held';
}

function citationField(citation: Record<string, unknown> | null, key: 'source' | 'guidelineVersion' | 'table' | 'row' | 'column'): string | null {
  if (!citation) return null;
  const nested =
    (key === 'table' || key === 'row' || key === 'column') && citation.locator && typeof citation.locator === 'object'
      ? (citation.locator as Record<string, unknown>)[key]
      : undefined;
  const value: unknown = nested ?? citation[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function extractCitationLocator(citation: Record<string, unknown> | null): string {
  if (!citation) return 'Stored evaluation citation';
  const parts: string[] = [];
  for (const key of ['source', 'guidelineVersion', 'table', 'row', 'column'] as const) {
    const val = citationField(citation, key);
    if (val) parts.push(val);
  }
  if (parts.length === 0) return 'Stored evaluation citation';
  return truncateText(parts.join(' '), 160);
}

function findGuidelineForCheck(check: GenomicCheck, guidelinesByRxcui: ReadonlyMap<string, GuidelineFile>): GuidelineFile | undefined {
  const curie = normalizeRxcuiCurie(check.rxcui);
  if (!curie) return undefined;
  return guidelinesByRxcui.get(curie);
}

function mapDrugAssessments(profile: GenomicProfileDto, knowledge: KnowledgeSet): DrugAssessmentContext[] {
  const guidelinesByRxcui = new Map<string, GuidelineFile>();
  for (const guideline of knowledge.allGuidelines()) {
    const curie = normalizeRxcuiCurie(guideline.rxcui);
    if (curie && !guidelinesByRxcui.has(curie)) {
      guidelinesByRxcui.set(curie, guideline);
    }
  }

  const checks: GenomicCheck[] = [...profile.medications];
  if (profile.check && !checks.some((item) => item.rxcui === profile.check?.rxcui)) {
    checks.push(profile.check);
  }

  const assessments: DrugAssessmentContext[] = [];
  for (const check of checks) {
    if (assessments.length >= 50) break;
    const rxcui = normalizeRxcuiCurie(check.rxcui);
    if (!rxcui) continue;
    const guideline = findGuidelineForCheck(check, guidelinesByRxcui);
    const drugName = truncateText(check.name?.trim() || guideline?.drug || rxcui, 80);

    for (const result of check.results) {
      if (assessments.length >= 50) break;
      const outcome = normalizeOutcome(check.word, result);
      const recommendation =
        result.recommendationText && result.recommendationText.trim().length > 0
          ? truncateText(result.recommendationText, 2000)
          : outcome === 'no-recommendation'
            ? 'No therapeutic recommendation stated in the loaded guideline.'
            : 'Held: deterministic guideline recommendation unavailable for clinical display.';

      assessments.push({
        drug: drugName,
        rxcui,
        outcome,
        cpicLevel: guideline?.cpicLevel ?? 'C',
        strength: normalizeStrength(result.strength),
        verbatimRecommendation: recommendation,
        citationLocator: extractCitationLocator(result.citation),
      });
    }
  }
  return assessments;
}

type MapDraftResult = { ok: true; result: DraftResult } | { ok: false; holdReason: string };

/**
 * The one shown result a draft for this drug may be checked against, with its wording exactly as stored. Anything else is a hold: a conflict,
 * changed knowledge, a held result beside a shown one, more than one result, or a gene whose phenotype is not resolved in the same evaluation.
 */
export function mapDraftResult(profile: GenomicProfileDto, knowledge: KnowledgeSet | undefined, rxcui: string): MapDraftResult {
  const hold = (holdReason: string): MapDraftResult => ({ ok: false, holdReason });
  const curie = normalizeRxcuiCurie(rxcui);
  const candidates = profile.check ? [...profile.medications, profile.check] : profile.medications;
  const check = curie ? candidates.find((item) => normalizeRxcuiCurie(item.rxcui) === curie) : undefined;
  if (!check) return hold('draft-drug-not-checked');
  if (check.conflict) return hold('draft-result-conflict');
  if (check.knowledgeChanged) return hold('draft-knowledge-changed');
  if (check.word !== 'review' || check.results.length !== 1) return hold('draft-no-single-shown-result');

  const result = check.results[0]!;
  if (result.outcome.trim().toLowerCase() !== 'shown') return hold('draft-no-single-shown-result');

  const guideline = knowledge?.allGuidelines().find((item) => normalizeRxcuiCurie(item.rxcui) === curie);
  if (!guideline) return hold('draft-guideline-not-loaded');

  const genes: { gene: string; phenotype: string }[] = [];
  for (const symbol of result.genes) {
    const gene = profile.genes.find((item) => item.gene === symbol && item.status === 'resolved');
    const phenotype = gene?.sources.find((source) => source.evaluationId === result.evaluationId)?.phenotype?.trim();
    if (!phenotype) return hold('draft-gene-not-resolved');
    genes.push({ gene: symbol, phenotype });
  }

  const parsed = draftResultSchema.safeParse({
    drug: (check.name ?? guideline.drug).trim().toLowerCase(),
    strength: normalizeStrength(result.strength),
    genes,
    guidelineId: guideline.id,
    guidelineVersion: citationField(result.citation, 'guidelineVersion') ?? guideline.guidelineVersion,
    locator: {
      table: citationField(result.citation, 'table') ?? 'not recorded',
      row: citationField(result.citation, 'row') ?? 'not recorded',
      column: citationField(result.citation, 'column'),
    },
    recommendationText: result.recommendationText,
    implication: result.implication,
  });
  return parsed.success ? { ok: true, result: parsed.data } : hold('draft-result-not-checkable');
}

function mapActiveMedications(profile: GenomicProfileDto): ActiveMedicationContext[] {
  const rolesByRxcui = new Map<string, Set<string>>();
  for (const gene of profile.genes) {
    for (const notice of gene.contextNotices ?? []) {
      const curie = normalizeRxcuiCurie(notice.medication.rxcui);
      if (!curie) continue;
      const set = rolesByRxcui.get(curie) ?? new Set<string>();
      set.add(`${gene.gene} ${notice.strength} ${notice.effect}`);
      rolesByRxcui.set(curie, set);
    }
  }

  const meds: ActiveMedicationContext[] = [];
  for (const med of profile.medications) {
    if (meds.length >= 50) break;
    const rxcui = normalizeRxcuiCurie(med.rxcui);
    if (!rxcui) continue;
    const modifierRoles = [...(rolesByRxcui.get(rxcui) ?? [])].sort().slice(0, 8);
    meds.push({
      drug: truncateText(med.name?.trim() || rxcui, 80),
      rxcui,
      modifierRoles,
    });
  }
  return meds;
}

export function mapGenomicProfileToAiPgxInput(profile: GenomicProfileDto, knowledge: KnowledgeSet | undefined, options: { now?: string } = {}): MapAiPgxContextResult {
  if (!knowledge) {
    return { ok: false, input: null, holdReasons: ['no-knowledge-set-loaded'] };
  }

  const holdReasons: string[] = [];
  for (const gene of profile.genes) {
    if (gene.status === 'conflict') {
      holdReasons.push(`gene-conflict:${gene.gene}`);
    }
  }

  const limitations = buildAssayLimitations(profile);
  const geneFindings: GeneFindingContext[] = [];
  for (const gene of profile.genes) {
    if (geneFindings.length >= 30) break;
    const mapped = mapResolvedGene(gene, knowledge, limitations);
    if (mapped) geneFindings.push(mapped);
  }

  if (geneFindings.length === 0) {
    holdReasons.push('no-resolved-pgx-genes');
  }

  if (holdReasons.length > 0) {
    return { ok: false, input: null, holdReasons };
  }

  const evaluatedTimestamps = profile.genes
    .filter((gene) => gene.status === 'resolved')
    .flatMap((gene) => gene.sources.map((s) => s.evaluatedAt))
    .filter((ts) => !Number.isNaN(Date.parse(ts)))
    .sort();
  const latestEvaluatedAt = evaluatedTimestamps[evaluatedTimestamps.length - 1];
  const generatedAt = options.now ?? (latestEvaluatedAt ? new Date(latestEvaluatedAt).toISOString() : new Date().toISOString());

  return {
    ok: true,
    holdReasons: [],
    input: {
      ageBand: 'unknown',
      activeMedications: mapActiveMedications(profile),
      geneFindings,
      deterministicDrugAssessments: mapDrugAssessments(profile, knowledge),
      knowledgeSetId: truncateText(knowledge.id, 120),
      generatedAt,
      synthetic: knowledge.containsSynthetic,
    },
  };
}

/**
 * Projects a loaded Zone K `KnowledgeSet` and optional `GeneModifierSet` into zero-PHI
 * `ZoneKGroundingChunk`s for deterministic retrieval. Unverified and disputed guideline
 * cells are strictly excluded.
 */
export function buildZoneKGroundingChunks(knowledge: KnowledgeSet | undefined, modifiers?: GeneModifierSet): ZoneKGroundingChunk[] {
  if (!knowledge) return [];

  const chunks: ZoneKGroundingChunk[] = [];
  const knowledgeSetId = truncateText(knowledge.id, 120);
  const guidelines = [...knowledge.allGuidelines()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const guideline of guidelines) {
    const rxcui = normalizeRxcuiCurie(guideline.rxcui) ?? undefined;
    const primaryGene = guideline.genes.length === 1 && GENE_SYMBOL_RE.test(guideline.genes[0]!) ? guideline.genes[0] : undefined;

    guideline.recommendations.forEach((row, index) => {
      if (row.verification.state !== 'verified') return;
      const locatorParts = [guideline.provenance.source, guideline.guidelineVersion, row.locator.table, row.locator.row];
      if (row.locator.column) locatorParts.push(row.locator.column);

      const whenSummary = Object.entries(row.when)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([g, p]) => `${g}=${p}`)
        .join(', ');

      const textParts = [`Phenotype: ${whenSummary}.`, `Strength: ${row.strength}.`, row.recommendationText];
      if (row.implication) textParts.push(`Implication: ${row.implication}`);

      chunks.push({
        chunkId: truncateText(`guideline:${guideline.id}:row:${index}`, 120),
        sourceKind: 'cpic-guideline',
        ...(primaryGene ? { gene: primaryGene } : {}),
        drug: truncateText(guideline.drug, 80),
        ...(rxcui ? { rxcui } : {}),
        title: truncateText(`${guideline.title} (${whenSummary})`, 160),
        text: truncateText(textParts.join(' '), 2000),
        citationLocator: truncateText(locatorParts.join(' '), 160),
        knowledgeSetId,
      });
    });
  }

  if (modifiers) {
    modifiers.allModifiers().forEach((mod, index) => {
      const rxcui = normalizeRxcuiCurie(mod.rxcui) ?? undefined;
      const gene = GENE_SYMBOL_RE.test(mod.gene) ? mod.gene : undefined;
      const rowPart = mod.locator.row ? ` row ${mod.locator.row}` : '';
      chunks.push({
        chunkId: truncateText(`modifier:${mod.listId}:${mod.rxcui}:${mod.gene}:${index}`, 120),
        sourceKind: 'fda-modifier-table',
        ...(gene ? { gene } : {}),
        drug: truncateText(mod.ingredient, 80),
        ...(rxcui ? { rxcui } : {}),
        title: truncateText(`${mod.ingredient} — ${mod.gene} ${mod.strength} ${mod.effect}`, 160),
        text: truncateText(
          `${mod.ingredient} (${rxcui ?? mod.rxcui}) is listed as a ${mod.strength} ${mod.effect} of ${mod.gene} in ${mod.source} ${mod.sourceVersion} (${mod.locator.table}${rowPart}).`,
          2000,
        ),
        citationLocator: truncateText(`${mod.source} ${mod.sourceVersion} ${mod.locator.table}${rowPart}`, 160),
        knowledgeSetId,
      });
    });
  }

  return chunks;
}
