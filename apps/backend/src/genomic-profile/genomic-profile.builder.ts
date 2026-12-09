import {
  BUNDLED_THERAPEUTIC_CLASSES,
  CLINICAL_USE,
  type CandidateNotice,
  type ContextNotice,
  type EvaluationSummaryDto,
  type GenomicCheck,
  type GenomicCheckResult,
  type GenomicCheckWord,
  type GenomicClassComparison,
  type GenomicClassPeer,
  type GenomicGene,
  type GenomicGeneSimulationDiff,
  type GenomicGeneSource,
  type GenomicMedicationSimulationDiff,
  type GenomicProfileDto,
  type GenomicSimulation,
  type TherapeuticClass,
} from '@telesphoros/shared-types';

/**
 * Spec 044 slice A: the patient's genomic profile and the medication check, built from stored evaluations only (D6). A pure function: no
 * I/O, no engine, no clock. Every rule below is numbered as in `specs/044-genomic-profile-medication-check/plan-slice-a.md`.
 */

/** One current evaluation as the evaluation list presents it, with the RxCUI each stored result carries (by result id; null for schema 1.2). */
export interface ProfileEvaluation {
  evaluation: EvaluationSummaryDto;
  drugRxcuiByResultId: ReadonlyMap<string, string | null>;
}

/** The fields of a recorded medication the check needs. */
export interface ProfileMedication {
  rxcui: string;
  name: string;
  status: 'active' | 'stopped';
  current: boolean;
  /** Spec 045 D4: a modifier with no recorded start is named with that said. Absent reads as not recorded. */
  startMonth?: string | null;
}

/** Spec 045 N1: what a loaded gene modifier list says about one ingredient and gene (`GeneModifier`, read through its fields only). */
export interface ProfileModifier {
  gene: string;
  effect: 'inhibitor' | 'inducer';
  strength: 'strong' | 'moderate';
  locator: { table: string; row?: string };
  listId: string;
  source: string;
  sourceVersion: string;
  sourceUrl: string;
}

/** The loaded lists, looked up by exact RxNorm id (PN-3). Undefined while none is loaded (PN-6). */
export type ModifierLookup = (rxcui: string) => readonly ProfileModifier[];

export interface ProfileInput {
  patientId: string;
  evaluations: readonly ProfileEvaluation[];
  medications: readonly ProfileMedication[];
  /** `?rxcui=`, or undefined. */
  checkRxcui?: string;
  capped: boolean;
  /** Spec 045 N2: the loaded gene modifier lists; undefined when none is loaded. */
  modifiersOf?: ModifierLookup;
  /** Spec 056 Slice 1: therapeutic class groupings; defaults to `BUNDLED_THERAPEUTIC_CLASSES`. */
  therapeuticClasses?: readonly TherapeuticClass[];
  /** Spec 064 Slice 1: optional hypothetical RxCUIs to add or stop in a read-only what-if scenario. */
  simulateAddRxcuis?: readonly string[];
  simulateStopRxcuis?: readonly string[];
  /** Optional display name lookup for simulated RxCUIs (pure; defaults to returning null). */
  drugNameOf?: (rxcui: string) => string | null;
  /** Optional combination lookup against the verified drug list (pure; defaults to false). */
  combinationOf?: (rxcui: string) => boolean;
}

/** Rule 1: current, active and verified. Only these feed the profile and the checks. */
const usable = (e: EvaluationSummaryDto) => e.current && e.state === 'active' && e.advisory.patientLink === 'verified';
/** Rule 1: current and active, but no second person has verified the patient link. Listed apart, used nowhere. */
const awaitingLink = (e: EvaluationSummaryDto) => e.current && e.state === 'active' && e.advisory.patientLink === 'unverified';

/** Code-unit order, the same in every locale (no `localeCompare`). */
function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** What a source says about its gene, when it resolved it: the phenotype, or the activity score where that is all it gives. */
function resolvedValue(source: GenomicGeneSource): string | null {
  if (source.phenotype !== null) return `phenotype:${source.phenotype}`;
  if (source.activityScore !== null) return `activity-score:${source.activityScore}`;
  return null;
}

/**
 * Rule 2: one entry per gene, every source listed. `conflict` when two sources resolved it differently; `not-resolved` when no source
 * resolved it; otherwise `resolved`. A source that could not resolve the gene beside one that did is listed, and is not a conflict: it says
 * nothing different, only less.
 */
function genesOf(evaluations: readonly ProfileEvaluation[]): GenomicGene[] {
  const byGene = new Map<string, GenomicGeneSource[]>();
  for (const { evaluation } of evaluations) {
    for (const state of evaluation.geneStates) {
      const sources = byGene.get(state.gene) ?? [];
      sources.push({
        evaluationId: evaluation.id,
        reportId: evaluation.reportId,
        evaluatedAt: evaluation.createdAt,
        state: state.state,
        phenotype: state.phenotype,
        diplotype: state.diplotype,
        activityScore: state.activityScore,
        reasonCode: state.reasonCode,
      });
      byGene.set(state.gene, sources);
    }
  }
  const entries = [...byGene.entries()].sort(([a], [b]) => byText(a, b));
  return entries.map(([gene, sources]) => {
    const values = new Set(sources.map(resolvedValue).filter((value): value is string => value !== null));
    const status = values.size === 0 ? 'not-resolved' : values.size > 1 ? 'conflict' : 'resolved';
    const ordered = [...sources].sort((a, b) => byText(a.evaluatedAt, b.evaluatedAt) || byText(a.evaluationId, b.evaluationId));
    return { gene, status, sources: ordered } as GenomicGene;
  });
}

/** Rule 4: Review before Held before No recommendation (founder decision P1); every matching result is still listed. */
function wordOf(results: readonly GenomicCheckResult[]): GenomicCheckWord {
  if (results.some((r) => r.outcome === 'shown')) return 'review';
  if (results.some((r) => r.outcome === 'held')) return 'held';
  if (results.some((r) => r.outcome === 'abstained' || r.outcome === 'no-published-recommendation')) return 'no-recommendation';
  return 'no-guideline-loaded';
}

const changed = (e: EvaluationSummaryDto) => e.advisory.knowledge?.status === 'changed';

function checkOf(rxcui: string, name: string | null, combination: boolean, evaluations: readonly ProfileEvaluation[], genes: readonly GenomicGene[]): GenomicCheck {
  const matched: Array<{ evaluation: EvaluationSummaryDto; result: GenomicCheckResult }> = [];
  for (const { evaluation, drugRxcuiByResultId } of evaluations) {
    for (const result of evaluation.results) {
      // Rule 3: RxCUI equality only. A result with no RxCUI (schema 1.2 knowledge) matches nothing; no name is ever compared.
      const resultRxcui = drugRxcuiByResultId.get(result.id) ?? null;
      if (resultRxcui === null || resultRxcui !== rxcui) continue;
      matched.push({
        evaluation,
        result: {
          evaluationId: evaluation.id,
          resultId: result.id,
          outcome: result.outcome,
          reasonCode: result.reasonCode,
          strength: result.strength,
          recommendationText: result.recommendationText,
          implication: result.implication,
          citation: result.citation,
          genes: result.genes,
          // B2-D5: the evaluation's stored scope, unchanged, for the signed-knowledge label (K2c).
          scope: evaluation.scope,
        },
      });
    }
  }
  const results = matched.map((m) => m.result);
  const word = wordOf(results);
  // Rule 5: a matching result that used a gene the sources disagree on.
  const conflicted = new Set(genes.filter((g) => g.status === 'conflict').map((g) => g.gene));
  const conflict = results.some((r) => r.genes.some((gene) => conflicted.has(gene)));
  // Rule 6: guidelines changed since a matching result; with no match, since any evaluation, because the loaded set may now have this drug.
  const knowledgeChanged = word === 'no-guideline-loaded' ? evaluations.some((e) => changed(e.evaluation)) : matched.some((m) => changed(m.evaluation));
  return { rxcui, name, combination, word, knowledgeChanged, conflict, results };
}

/**
 * Spec 045 N2, rules 2, 4 and 5 of plan-slice-n2.md: one notice for every gene asked about and every current, active medication a loaded list
 * names against it, by exact RxNorm id, in gene order and then medication name order. A medication recorded twice gives one notice.
 */
function noticesFor(genes: Iterable<string>, active: readonly ProfileMedication[], modifiersOf: ModifierLookup): ContextNotice[] {
  const medications = [...active].sort((a, b) => byText(a.name, b.name) || byText(a.rxcui, b.rxcui));
  const notices: ContextNotice[] = [];
  const seen = new Set<string>();
  for (const gene of [...new Set(genes)].sort(byText)) {
    for (const medication of medications) {
      for (const modifier of modifiersOf(medication.rxcui)) {
        const key = `${gene}\0${medication.rxcui}`;
        if (modifier.gene !== gene || seen.has(key)) continue;
        seen.add(key);
        notices.push({
          kind: 'gene-modifier',
          gene,
          medication: { rxcui: medication.rxcui, name: medication.name, startRecorded: Boolean(medication.startMonth) },
          effect: modifier.effect,
          strength: modifier.strength,
          source: {
            listId: modifier.listId,
            source: modifier.source,
            sourceVersion: modifier.sourceVersion,
            sourceUrl: modifier.sourceUrl,
            table: modifier.locator.table,
            row: modifier.locator.row ?? null,
          },
        });
      }
    }
  }
  return notices;
}

/**
 * Spec 045 N4: the drug being considered (`?rxcui=`) as a modifier of genes this patient's guidance rests on. One notice per listed gene, naming
 * the current medications whose matching results used it, then the checked drug itself when its own did (rules 2 and 4). A notice with nothing
 * affected is left out (N4-D1), and a drug the patient already takes gets none: its effect is N2's notice on the rows (rule 8).
 */
function candidateNoticesFor(check: GenomicCheck, medications: readonly GenomicCheck[], modifiersOf: ModifierLookup): CandidateNotice[] {
  if (medications.some((m) => m.rxcui === check.rxcui)) return [];
  if (check.results.length === 0 && medications.every((m) => m.results.length === 0)) return [];
  const notices: CandidateNotice[] = [];
  const seen = new Set<string>();
  for (const modifier of modifiersOf(check.rxcui)) {
    if (seen.has(modifier.gene)) continue;
    seen.add(modifier.gene);
    const usesGene = (c: GenomicCheck) => c.results.some((r) => r.genes.includes(modifier.gene));
    const others = new Map(medications.filter(usesGene).map((m) => [m.rxcui, m.name ?? m.rxcui] as const));
    const affected: CandidateNotice['affected'] = [...others]
      .sort(([rxcuiA, nameA], [rxcuiB, nameB]) => byText(nameA, nameB) || byText(rxcuiA, rxcuiB))
      .map(([rxcui, name]) => ({ rxcui, name, self: false }));
    if (usesGene(check)) affected.push({ rxcui: check.rxcui, name: check.name, self: true });
    if (affected.length === 0) continue;
    notices.push({
      kind: 'candidate-modifier',
      gene: modifier.gene,
      effect: modifier.effect,
      strength: modifier.strength,
      affected,
      source: {
        listId: modifier.listId,
        source: modifier.source,
        sourceVersion: modifier.sourceVersion,
        sourceUrl: modifier.sourceUrl,
        table: modifier.locator.table,
        row: modifier.locator.row ?? null,
      },
    });
  }
  return notices.sort((a, b) => byText(a.gene, b.gene));
}

function classComparisonsOf(
  classes: readonly TherapeuticClass[],
  evaluations: readonly ProfileEvaluation[],
  genes: readonly GenomicGene[],
  activeMedChecks: readonly GenomicCheck[],
  withNotices?: (c: GenomicCheck) => GenomicCheck,
  modifiersOf?: ModifierLookup,
  combinationOf?: (rxcui: string) => boolean,
): GenomicClassComparison[] {
  const activeByRxcui = new Set(activeMedChecks.map((m) => m.rxcui));
  const groups = classes.map((group): GenomicClassComparison => {
    const activeMedicationRxcuis = [...new Set(group.drugs.map((d) => d.rxcui).filter((rxcui) => activeByRxcui.has(rxcui)))].sort(byText);
    const peers: GenomicClassPeer[] = group.drugs.map((drug) => {
      const isActiveMedication = activeByRxcui.has(drug.rxcui);
      const rawCheck = checkOf(drug.rxcui, null, combinationOf?.(drug.rxcui) ?? false, evaluations, genes);
      const evaluatedInStoredReports = rawCheck.results.length > 0;
      const peerGenes = [...new Set([...rawCheck.results.flatMap((r) => r.genes), ...(drug.requiredGenesHint ?? [])])].sort(byText);
      const check = evaluatedInStoredReports ? (withNotices ? withNotices(rawCheck) : rawCheck) : null;
      return {
        rxcui: drug.rxcui,
        name: drug.name,
        displayName: drug.displayName,
        isActiveMedication,
        evaluatedInStoredReports,
        check,
        genes: peerGenes,
        ...(modifiersOf ? { candidateNotices: candidateNoticesFor(rawCheck, activeMedChecks, modifiersOf) } : {}),
      };
    });
    peers.sort((a, b) => (a.isActiveMedication === b.isActiveMedication ? byText(a.name, b.name) : a.isActiveMedication ? -1 : 1));
    return {
      id: group.id,
      label: group.label,
      ...(group.atcPrefix !== undefined ? { atcPrefix: group.atcPrefix } : {}),
      sourceCitation: group.sourceCitation,
      activeMedicationRxcuis,
      peers,
    };
  });
  return groups.sort((a, b) => {
    const aActive = a.activeMedicationRxcuis.length > 0;
    const bActive = b.activeMedicationRxcuis.length > 0;
    return aActive === bActive ? byText(a.label, b.label) : aActive ? -1 : 1;
  });
}

function noticeKey(notice: ContextNotice): string {
  return `${notice.gene}\0${notice.medication.rxcui}`;
}

function diffNotices(
  baseline: readonly ContextNotice[],
  simulated: readonly ContextNotice[],
): { addedNotices: ContextNotice[]; removedNotices: ContextNotice[]; remainingNotices: ContextNotice[] } {
  const baseKeys = new Set(baseline.map(noticeKey));
  const simKeys = new Set(simulated.map(noticeKey));
  const addedNotices = simulated.filter((n) => !baseKeys.has(noticeKey(n)));
  const removedNotices = baseline.filter((n) => !simKeys.has(noticeKey(n)));
  const remainingNotices = simulated.filter((n) => baseKeys.has(noticeKey(n)));
  return { addedNotices, removedNotices, remainingNotices };
}

function simulationOf(
  addedInput: readonly string[] | undefined,
  stoppedInput: readonly string[] | undefined,
  evaluations: readonly ProfileEvaluation[],
  genes: readonly GenomicGene[],
  active: readonly ProfileMedication[],
  baselineMeds: readonly GenomicCheck[],
  modifiersOf: ModifierLookup | undefined,
  drugNameOf: ((rxcui: string) => string | null) | undefined,
  combinationOf?: (rxcui: string) => boolean,
): GenomicSimulation | undefined {
  const addedRxcuis = addedInput ? [...new Set(addedInput)] : [];
  const stoppedRxcuis = stoppedInput ? [...new Set(stoppedInput)] : [];
  if (addedRxcuis.length === 0 && stoppedRxcuis.length === 0) return undefined;

  const stoppedSet = new Set(stoppedRxcuis);
  const keptActive = active.filter((m) => !stoppedSet.has(m.rxcui));
  const keptRxcuis = new Set(keptActive.map((m) => m.rxcui));
  const addedMeds: ProfileMedication[] = addedRxcuis
    .filter((rxcui) => !keptRxcuis.has(rxcui))
    .map((rxcui) => ({
      rxcui,
      name: drugNameOf?.(rxcui) ?? rxcui,
      status: 'active',
      current: true,
      startMonth: null,
    }));
  const simulatedActive = [...keptActive, ...addedMeds];

  const geneDiffs: GenomicGeneSimulationDiff[] = genes.map((gene) => {
    const baselineNotices = modifiersOf ? noticesFor([gene.gene], active, modifiersOf) : [];
    const simulatedNotices = modifiersOf ? noticesFor([gene.gene], simulatedActive, modifiersOf) : [];
    return { gene: gene.gene, ...diffNotices(baselineNotices, simulatedNotices) };
  });

  const existingMedDiffs: GenomicMedicationSimulationDiff[] = baselineMeds.map((med) => {
    const scenarioState = stoppedSet.has(med.rxcui) ? ('simulated-stop' as const) : ('active' as const);
    const usedGenes = med.results.flatMap((r) => r.genes);
    const baselineNotices = modifiersOf ? noticesFor(usedGenes, active, modifiersOf) : [];
    const simulatedNotices = scenarioState === 'simulated-stop' || !modifiersOf ? [] : noticesFor(usedGenes, simulatedActive, modifiersOf);
    return {
      rxcui: med.rxcui,
      name: med.name,
      scenarioState,
      word: med.word,
      ...diffNotices(baselineNotices, simulatedNotices),
    };
  });

  const existingRxcuis = new Set(baselineMeds.map((m) => m.rxcui));
  const addedMedDiffs: GenomicMedicationSimulationDiff[] = addedRxcuis
    .filter((rxcui) => !existingRxcuis.has(rxcui))
    .map((rxcui) => {
      const check = checkOf(rxcui, drugNameOf?.(rxcui) ?? null, combinationOf?.(rxcui) ?? false, evaluations, genes);
      const usedGenes = check.results.flatMap((r) => r.genes);
      const simulatedNotices = modifiersOf ? noticesFor(usedGenes, simulatedActive, modifiersOf) : [];
      return {
        rxcui,
        name: check.name,
        scenarioState: 'simulated-add',
        word: check.word,
        addedNotices: simulatedNotices,
        removedNotices: [],
        remainingNotices: [],
      };
    });

  return {
    addedRxcuis,
    stoppedRxcuis,
    geneDiffs,
    medicationDiffs: [...existingMedDiffs, ...addedMedDiffs],
  };
}

export function buildGenomicProfile(input: ProfileInput): GenomicProfileDto {
  const used = input.evaluations.filter((e) => usable(e.evaluation));
  const genes = genesOf(used);
  // Rule 1: only current, active medications are modifiers (D4, P-D3); a stopped one never is.
  const active = input.medications.filter((m) => m.current && m.status === 'active');
  const medications = active.map((m) => checkOf(m.rxcui, m.name, input.combinationOf?.(m.rxcui) ?? false, used, genes));
  const check = input.checkRxcui === undefined ? null : checkOf(input.checkRxcui, null, input.combinationOf?.(input.checkRxcui) ?? false, used, genes);
  const classes = input.therapeuticClasses ?? BUNDLED_THERAPEUTIC_CLASSES;
  const profile: GenomicProfileDto = {
    patientId: input.patientId,
    clinicalUse: CLINICAL_USE,
    capped: input.capped,
    genes,
    awaitingLinkReview: input.evaluations.filter((e) => awaitingLink(e.evaluation)).map((e) => ({ evaluationId: e.evaluation.id, reportId: e.evaluation.reportId })),
    medications,
    check,
  };
  const { modifiersOf } = input;
  const simulation = simulationOf(input.simulateAddRxcuis, input.simulateStopRxcuis, used, genes, active, medications, modifiersOf, input.drugNameOf, input.combinationOf);
  // Rule 7 (PN-6): with no list loaded, nothing is added but the flag that says so.
  if (!modifiersOf) {
    return {
      ...profile,
      modifierLists: { loaded: false },
      classComparisons: classComparisonsOf(classes, used, genes, medications, undefined, undefined, input.combinationOf),
      ...(simulation ? { simulation } : {}),
    };
  }
  // Rules 2 and 3: a check's notices come from the genes its matching results used, so a check with no result has none. Rule 4: a card's from its gene.
  const withNotices = (c: GenomicCheck): GenomicCheck => ({
    ...c,
    contextNotices: noticesFor(
      c.results.flatMap((r) => r.genes),
      active,
      modifiersOf,
    ),
  });
  const medicationChecks = medications.map(withNotices);
  return {
    ...profile,
    genes: genes.map((gene) => ({ ...gene, contextNotices: noticesFor([gene.gene], active, modifiersOf) })),
    medications: medicationChecks,
    check: check === null ? null : { ...withNotices(check), candidateNotices: candidateNoticesFor(check, medications, modifiersOf) },
    modifierLists: { loaded: true },
    classComparisons: classComparisonsOf(classes, used, genes, medicationChecks, withNotices, modifiersOf, input.combinationOf),
    ...(simulation ? { simulation } : {}),
  };
}
