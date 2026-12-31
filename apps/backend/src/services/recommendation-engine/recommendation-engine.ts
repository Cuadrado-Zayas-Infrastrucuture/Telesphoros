import {
  type Citation,
  type DrugResult,
  type EvaluationContext,
  evaluationOptionsSchema,
  type EvaluationOptions,
  type EvaluationResult,
  type GeneEvidence,
  type GeneInput,
  geneInputsSchema,
  type GeneStateResult,
  type GuidelineFile,
  matchesActivityScorePredicate,
  matchesDailyDoseRange,
  matchesNumericRange,
  type ReasonCode,
  REASON_OUTCOME,
  REASON_PRECEDENCE,
  type RecommendationRow,
  type ResultIdentifiers,
} from '@telesphoros/cpic-schema';
import { mapCarrierPhenotype, mapPhenotype, mapQuantitativeActivity } from '../phenotype-engine/phenotype-engine';
import { genesKey, type KnowledgeSet } from '../knowledge/knowledge-set';

/** Thrown for a programming error (input that breaks the contract). The message never includes input values. */
export class EngineInputError extends Error {
  constructor() {
    super('The engine was given input that does not match its contract.');
    this.name = 'EngineInputError';
  }
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The deterministic rules engine: gene inputs + knowledge in, one result per drug and guideline out.
 *
 *  - It never decides anything itself: wording, strength and version are copied from the guideline.
 *  - A result is `shown` only when every gene resolved to a canonical phenotype AND the guideline has
 *    a cell for exactly that combination AND that cell has been verified. Every other case is one of
 *    the other four outcomes, with a reason code. Nothing is guessed, and a narrower row is never
 *    substituted for a combined table that cannot be applied.
 *  - Same input and knowledge always give the same output, in a fixed order. No clock, no I/O.
 */
export function evaluate(knowledge: KnowledgeSet, inputs: readonly GeneInput[], options: EvaluationOptions = {}): EvaluationResult {
  const parsedInputs = geneInputsSchema.safeParse(inputs);
  const parsedOptions = evaluationOptionsSchema.safeParse(options);
  if (!parsedInputs.success || !parsedOptions.success) throw new EngineInputError();

  const supplied = resolveSupplied(knowledge, parsedInputs.data);
  const stateOf = (gene: string): GeneStateResult => supplied.get(gene) ?? absent(gene);

  const drugs = [...new Set(parsedOptions.data.drugs ?? knowledge.drugs())].sort(byText);
  const results: DrugResult[] = [];
  const needed = new Set<string>();
  for (const drug of drugs) {
    const guidelines = knowledge.guidelinesForDrug(drug);
    if (guidelines.length === 0) {
      results.push({ outcome: 'no-guideline', drug, genes: [], geneStates: [], reasonCode: 'no-guideline-for-drug' });
      continue;
    }
    // A combined table replaces the narrower tables it names: those are never shown on their own.
    const superseded = new Set(guidelines.flatMap((guideline) => guideline.supersedes));
    const active = guidelines.filter((guideline) => !superseded.has(guideline.id));
    const byGenes = new Map<string, GuidelineFile[]>();
    for (const guideline of active) {
      const key = genesKey(guideline);
      byGenes.set(key, [...(byGenes.get(key) ?? []), guideline]);
    }
    for (const group of byGenes.values()) {
      for (const guideline of group) guideline.genes.forEach((gene) => needed.add(gene));
      if (group.length === 1 && group[0]!.context === undefined) {
        results.push(evaluateGuideline(knowledge, group[0]!, stateOf, parsedOptions.data.context));
        continue;
      }
      const statuses = group.map((guideline) => ({ guideline, status: checkGuidelineContext(guideline, parsedOptions.data.context) }));
      const matched = statuses.filter((entry) => entry.status === 'match').map((entry) => entry.guideline);
      if (matched.length === 1) {
        results.push(evaluateGuideline(knowledge, matched[0]!, stateOf, parsedOptions.data.context));
        continue;
      }
      const unionGenes = [...new Set(group.flatMap((g) => g.genes))].sort(byText);
      const states = unionGenes.map(stateOf);
      const geneStates = states.map(evidence);
      if (matched.length > 1) {
        results.push({ outcome: 'held', drug, genes: unionGenes, geneStates, reasonCode: 'knowledge-gap', citation: null });
        continue;
      }
      const problems = states.flatMap((state) => (state.reasonCode === null ? [] : [state.reasonCode]));
      if (states.some((state) => state.state === 'unresolved')) {
        results.push(holdOrAbstain(drug, unionGenes, geneStates, problems));
        continue;
      }
      const stateByGene = new Map(states.map((state) => [state.gene, state]));
      const missingContextCandidates = statuses.filter((entry) => entry.status === 'missing-context').map((entry) => entry.guideline);
      if (problems.length > 0 && !missingContextCandidates.some((guideline) => guideline.recommendations.some((row) => matchesRowGenes(guideline, row, stateByGene)))) {
        results.push(holdOrAbstain(drug, unionGenes, geneStates, problems));
        continue;
      }
      const reasonCode: ReasonCode = missingContextCandidates.length > 0 ? 'clinical-context-required' : 'knowledge-gap';
      results.push({ outcome: 'held', drug, genes: unionGenes, geneStates, reasonCode, citation: null });
    }
  }

  const geneStates = [...new Set([...supplied.keys(), ...needed])].sort(byText).map(stateOf);
  return { knowledgeSetId: knowledge.id, geneStates, results };
}

const absent = (gene: string): GeneStateResult => ({ gene, state: 'absent', phenotype: null, diplotype: null, activityScore: null, reasonCode: 'gene-absent' });
const unresolved = (gene: string, reasonCode: ReasonCode): GeneStateResult => ({ gene, state: 'unresolved', phenotype: null, diplotype: null, activityScore: null, reasonCode });

/** One state per gene the report mentions. A gene mentioned twice is never resolved by picking one. */
function resolveSupplied(knowledge: KnowledgeSet, inputs: readonly GeneInput[]): Map<string, GeneStateResult> {
  const byGene = new Map<string, GeneInput[]>();
  for (const input of inputs) byGene.set(input.gene, [...(byGene.get(input.gene) ?? []), input]);

  const states = new Map<string, GeneStateResult>();
  for (const gene of [...byGene.keys()].sort(byText)) {
    const occurrences = byGene.get(gene)!;
    if (occurrences.length > 1) {
      const first = JSON.stringify(occurrences[0]);
      const identical = occurrences.every((occurrence) => JSON.stringify(occurrence) === first);
      states.set(gene, unresolved(gene, identical ? 'duplicate-identical' : 'duplicate-gene-conflict'));
      continue;
    }
    states.set(gene, resolveOne(knowledge, occurrences[0]!));
  }
  return states;
}

type ContextMatchStatus = 'match' | 'missing-context' | 'mismatch';

function checkGuidelineContext(guideline: GuidelineFile, context?: EvaluationContext): ContextMatchStatus {
  const required = guideline.context;
  if (!required) return 'match';
  let missing = false;
  if (required.indication) {
    if (context?.indicationCode === undefined) missing = true;
    else if (context.indicationCode !== required.indication.code) return 'mismatch';
  }
  if (required.population && required.population !== 'all') {
    if (context?.population === undefined) missing = true;
    else if (context.population !== required.population) return 'mismatch';
  }
  if (required.route) {
    if (context?.route === undefined) missing = true;
    else if (!required.route.includes(context.route)) return 'mismatch';
  }
  if (required.ageYears) {
    if (context?.ageYears === undefined) missing = true;
    else if (!matchesNumericRange(required.ageYears, context.ageYears)) return 'mismatch';
  }
  if (required.weightKg) {
    if (context?.weightKg === undefined) missing = true;
    else if (!matchesNumericRange(required.weightKg, context.weightKg)) return 'mismatch';
  }
  if (required.doseIntent !== undefined) {
    if (context?.doseIntent === undefined) missing = true;
    else if (context.doseIntent !== required.doseIntent) return 'mismatch';
  }
  if (required.dailyDose) {
    if (context?.dailyDose === undefined) missing = true;
    else if (!matchesDailyDoseRange(required.dailyDose, context.dailyDose)) return 'mismatch';
  }
  if (required.treatmentHistory !== undefined) {
    if (context?.treatmentHistory === undefined) missing = true;
    else if (context.treatmentHistory !== required.treatmentHistory) return 'mismatch';
  }
  if (required.therapyPhase !== undefined) {
    if (context?.therapyPhase === undefined) missing = true;
    else if (context.therapyPhase !== required.therapyPhase) return 'mismatch';
  }
  if (required.alternativesAvailable !== undefined) {
    if (context?.alternativesAvailable === undefined) missing = true;
    else if (context.alternativesAvailable !== required.alternativesAvailable) return 'mismatch';
  }
  return missing ? 'missing-context' : 'match';
}

function resolveOne(knowledge: KnowledgeSet, input: GeneInput): GeneStateResult {
  const { gene } = input;
  switch (input.state) {
    case 'null':
      return { gene, state: 'null', phenotype: null, diplotype: null, activityScore: null, reasonCode: 'sentinel-literal-in-source' };
    case 'unresolved':
      return unresolved(gene, input.reasonCode);
    case 'canonical': {
      const map = knowledge.gene(gene);
      if (!map) return unresolved(gene, 'no-gene-definition');
      // Only the gene's own canonical terms are recognized: no case folding, no synonyms.
      if (!map.phenotypes.includes(input.phenotype)) return unresolved(gene, 'other-gene-unresolved');
      return { gene, state: 'canonical', phenotype: input.phenotype, diplotype: null, activityScore: null, reasonCode: null };
    }
    case 'diplotype': {
      const map = knowledge.gene(gene);
      if (!map) return unresolved(gene, 'no-gene-definition');
      const mapped = mapPhenotype(map, input.diplotype);
      if (mapped.status === 'unresolved') return unresolved(gene, mapped.reasonCode);
      return { gene, state: 'canonical', phenotype: mapped.phenotype, diplotype: mapped.diplotype, activityScore: mapped.activityScore, reasonCode: null };
    }
    case 'carrier': {
      const map = knowledge.gene(gene);
      if (!map) return unresolved(gene, 'no-gene-definition');
      const mapped = mapCarrierPhenotype(map, input.allele, input.carrierState);
      if (mapped.status === 'unresolved') return unresolved(gene, mapped.reasonCode);
      return { gene, state: 'canonical', phenotype: mapped.phenotype, diplotype: null, activityScore: null, reasonCode: null };
    }
    case 'activity': {
      const map = knowledge.gene(gene);
      if (!map) return unresolved(gene, 'no-gene-definition');
      const mapped = mapQuantitativeActivity(map, input.value, input.unit);
      if (mapped.status === 'unresolved') return unresolved(gene, mapped.reasonCode);
      return { gene, state: 'canonical', phenotype: mapped.phenotype, diplotype: null, activityScore: mapped.activityScore, reasonCode: null };
    }
  }
}

const evidence = (state: GeneStateResult): GeneEvidence => ({ gene: state.gene, state: state.state, phenotype: state.phenotype, reasonCode: state.reasonCode });

function citationFor(knowledge: KnowledgeSet, guideline: GuidelineFile, row: RecommendationRow): Citation {
  // Only signers the production load verified; nothing is added otherwise, so an unsigned citation keeps its exact shape.
  const signedBy = knowledge.files.find((file) => file.id === guideline.id)?.signedBy;
  return {
    guidelineId: guideline.id,
    guidelineVersion: guideline.guidelineVersion,
    sourceUrl: guideline.provenance.sourceUrl,
    locator: { table: row.locator.table, row: row.locator.row, column: row.locator.column ?? null },
    verification: row.verification.state,
    ...(signedBy && signedBy.length > 0 ? { signedBy: [...signedBy] } : {}),
  };
}

/**
 * The standard identifiers of a cell (spec 033 K2-6), only when the guideline and every gene map it reads are schema 1.3+.
 * Copied, never looked up elsewhere, and never used to choose a cell or an outcome.
 */
function identifiersFor(knowledge: KnowledgeSet, guideline: GuidelineFile, row: RecommendationRow): { identifiers?: ResultIdentifiers } {
  const hasGuidelineIds = guideline.schemaVersion !== '1.2';
  if (!hasGuidelineIds || guideline.rxcui === undefined || row.origin === undefined) return {};
  const genes: ResultIdentifiers['genes'] = [];
  for (const gene of guideline.genes) {
    const map = knowledge.gene(gene);
    const hasMapIds = map !== undefined && map.schemaVersion !== '1.2';
    if (!hasMapIds || map.hgncId === undefined) return {};
    genes.push({ gene, hgncId: map.hgncId, pharmvarVersion: map.pharmvarVersion ?? null });
  }
  return { identifiers: { rxcui: guideline.rxcui, genes, origin: row.origin } };
}

function matchesRowGenes(guideline: GuidelineFile, row: RecommendationRow, stateByGene: ReadonlyMap<string, GeneStateResult>): boolean {
  const predicates = row.whenPredicates;
  for (const gene of guideline.genes) {
    const state = stateByGene.get(gene);
    if (!state) return false;
    const requiredPresence = predicates?.genePresence?.[gene] ?? 'result';
    if (requiredPresence === 'no-result') {
      if (state.state !== 'null' && state.state !== 'absent') return false;
      continue;
    }
    if (state.state !== 'canonical' || row.when[gene] !== state.phenotype) return false;
    const scorePredicate = predicates?.activityScores?.[gene];
    if (scorePredicate !== undefined) {
      if (state.activityScore === null || !matchesActivityScorePredicate(scorePredicate, state.activityScore)) return false;
    }
  }
  return true;
}

function checkRowContext(row: RecommendationRow, context?: EvaluationContext): ContextMatchStatus {
  const predicates = row.whenPredicates;
  if (!predicates) return 'match';
  let missing = false;
  if (predicates.ageYears !== undefined) {
    if (context?.ageYears === undefined) missing = true;
    else if (!matchesNumericRange(predicates.ageYears, context.ageYears)) return 'mismatch';
  }
  if (predicates.weightKg !== undefined) {
    if (context?.weightKg === undefined) missing = true;
    else if (!matchesNumericRange(predicates.weightKg, context.weightKg)) return 'mismatch';
  }
  if (predicates.doseIntent !== undefined) {
    if (context?.doseIntent === undefined) missing = true;
    else if (context.doseIntent !== predicates.doseIntent) return 'mismatch';
  }
  if (predicates.dailyDose !== undefined) {
    if (context?.dailyDose === undefined) missing = true;
    else if (!matchesDailyDoseRange(predicates.dailyDose, context.dailyDose)) return 'mismatch';
  }
  if (predicates.treatmentHistory !== undefined) {
    if (context?.treatmentHistory === undefined) missing = true;
    else if (context.treatmentHistory !== predicates.treatmentHistory) return 'mismatch';
  }
  if (predicates.therapyPhase !== undefined) {
    if (context?.therapyPhase === undefined) missing = true;
    else if (context.therapyPhase !== predicates.therapyPhase) return 'mismatch';
  }
  if (predicates.alternativesAvailable !== undefined) {
    if (context?.alternativesAvailable === undefined) missing = true;
    else if (context.alternativesAvailable !== predicates.alternativesAvailable) return 'mismatch';
  }
  return missing ? 'missing-context' : 'match';
}

function holdOrAbstain(drug: string, genes: string[], geneStates: GeneEvidence[], problems: readonly ReasonCode[]): DrugResult {
  const reasonCode = REASON_PRECEDENCE.find((code) => problems.includes(code)) ?? problems[0]!;
  return REASON_OUTCOME[reasonCode] === 'abstained'
    ? { outcome: 'abstained', drug, genes, geneStates, reasonCode: 'association-abstained' }
    : { outcome: 'held', drug, genes, geneStates, reasonCode, citation: null };
}

function evaluateGuideline(knowledge: KnowledgeSet, guideline: GuidelineFile, stateOf: (gene: string) => GeneStateResult, context?: EvaluationContext): DrugResult {
  const { drug, genes } = guideline;
  const states = genes.map(stateOf);
  const geneStates = states.map(evidence);
  const problems = states.flatMap((state) => (state.reasonCode === null ? [] : [state.reasonCode]));

  // Hard unresolved genes (duplicates, malformed diplotype, unknown allele, association-abstained) NEVER match any row, not even no-result cells.
  // Use full REASON_PRECEDENCE across all gene problems so holds (e.g. sentinel-literal-in-source) still take precedence over abstention.
  if (states.some((state) => state.state === 'unresolved')) {
    return holdOrAbstain(drug, genes, geneStates, problems);
  }

  const stateByGene = new Map(states.map((state) => [state.gene, state]));
  const geneMatched = guideline.recommendations.filter((candidate) => matchesRowGenes(guideline, candidate, stateByGene));
  const rowStatuses = geneMatched.map((candidate) => ({ row: candidate, status: checkRowContext(candidate, context) }));
  const matched = rowStatuses.filter((entry) => entry.status === 'match').map((entry) => entry.row);

  if (matched.length === 0) {
    if (rowStatuses.some((entry) => entry.status === 'missing-context')) {
      return { outcome: 'held', drug, genes, geneStates, reasonCode: 'clinical-context-required', citation: null };
    }
    if (problems.length > 0) return holdOrAbstain(drug, genes, geneStates, problems);
    // No cell for this combination is a gap in the knowledge, not a published "No recommendation": a person must look (audit DATA-01).
    return { outcome: 'held', drug, genes, geneStates, reasonCode: 'knowledge-gap', citation: null };
  }

  // Fail closed on any ambiguous multi-row match: never silently pick the first row.
  if (matched.length > 1) {
    return { outcome: 'held', drug, genes, geneStates, reasonCode: 'knowledge-gap', citation: null };
  }

  const row = matched[0]!;

  const citation = citationFor(knowledge, guideline, row);
  const ids = identifiersFor(knowledge, guideline, row);
  // The wording of a cell that has not been verified is never exposed, not even to a reviewer-facing field.
  if (row.verification.state === 'unverified') return { outcome: 'held', drug, genes, geneStates, reasonCode: 'out-of-review-scope', citation, ...ids };
  if (row.verification.state === 'disputed') return { outcome: 'held', drug, genes, geneStates, reasonCode: 'cell-disputed', citation, ...ids };

  if (row.strength === 'No recommendation') {
    return {
      outcome: 'no-published-recommendation',
      drug,
      genes,
      geneStates,
      reasonCode: 'no-published-recommendation',
      citation,
      strength: row.strength,
      recommendationText: row.recommendationText,
      implication: row.implication ?? null,
      ...ids,
    };
  }
  return { outcome: 'shown', drug, genes, geneStates, strength: row.strength, citation, recommendationText: row.recommendationText, implication: row.implication ?? null, ...ids };
}
