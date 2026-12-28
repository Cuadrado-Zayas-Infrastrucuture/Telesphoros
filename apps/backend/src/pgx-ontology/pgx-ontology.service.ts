import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CopyNumberSupportConfig, ExternalRef, GuidelineContext } from '@telesphoros/cpic-schema';
import { ALLOWLISTED_PGX_GENES } from '@telesphoros/fhir-utils';
import { BUNDLED_THERAPEUTIC_CLASSES } from '@telesphoros/shared-types';
import { GENE_MODIFIERS, type GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import { LAB_KNOWLEDGE, SYNTHETIC_KNOWLEDGE } from '../lab-reports/evaluations.service';
import type { KnowledgeSet } from '../services/knowledge/knowledge-set';
import type { PgxOntologyLookupQuery } from './pgx-ontology.schemas';
import {
  type PgxOntologyGeneModifier,
  PgxOntologyRepository,
  type PgxOntologyZoneKCell,
  type PgxOntologyZoneKGene,
  type PgxOntologyZoneKGuideline,
} from './pgx-ontology.repository';

export type PgxOntologySource = 'zone-k-postgres' | 'memory-knowledge' | 'baseline-only';

export interface PgxOntologyGeneSummary {
  readonly symbol: string;
  readonly allowlisted: boolean;
  readonly allowlistedHgncId: string | null;
  readonly hgncId: string | null;
  readonly pharmvarVersion: string | null;
  readonly methodType: PgxOntologyZoneKGene['methodType'];
  readonly copyNumberSupport: CopyNumberSupportConfig | null;
  readonly phenotypes: readonly string[];
  readonly alleleCount: number;
  readonly guidelineIds: readonly string[];
}

export interface PgxOntologyTherapeuticDrug {
  readonly rxcui: string;
  readonly name: string;
  readonly displayName: string;
  readonly requiredGenesHint: readonly string[];
  readonly guidelineIds: readonly string[];
}

export interface PgxOntologyTherapeuticClass {
  readonly id: string;
  readonly label: string;
  readonly atcPrefix: string | null;
  readonly sourceCitation: string;
  readonly drugs: readonly PgxOntologyTherapeuticDrug[];
}

export interface PgxOntologyGuideline extends PgxOntologyZoneKGuideline {
  readonly verifiedCellCount: number;
  readonly heldCellCount: number;
}

export interface PgxOntologyOverview {
  readonly source: PgxOntologySource;
  readonly knowledgeSet: {
    readonly id: string;
    readonly mode: 'production' | 'non-production';
    readonly containsSynthetic: boolean;
    readonly projectedAt: string | null;
  } | null;
  readonly geneModifiers: {
    readonly id: string | null;
    readonly count: number;
    readonly entries: readonly PgxOntologyGeneModifier[];
  };
  readonly counts: {
    readonly allowlistedGenes: number;
    readonly loadedGenes: number;
    readonly therapeuticClasses: number;
    readonly guidelines: number;
    readonly verifiedCells: number;
    readonly heldCells: number;
    readonly modifiers: number;
  };
  readonly genes: readonly PgxOntologyGeneSummary[];
  readonly therapeuticClasses: readonly PgxOntologyTherapeuticClass[];
}

export interface PgxOntologyLookupResult {
  readonly source: PgxOntologySource;
  readonly knowledgeSetId: string | null;
  readonly query: PgxOntologyLookupQuery;
  readonly therapeuticClasses: readonly PgxOntologyTherapeuticClass[];
  readonly genes: readonly PgxOntologyGeneSummary[];
  readonly guidelines: readonly PgxOntologyGuideline[];
  readonly modifiers: readonly PgxOntologyGeneModifier[];
}

interface ResolvedOntology {
  readonly source: PgxOntologySource;
  readonly knowledgeSet: PgxOntologyOverview['knowledgeSet'];
  readonly loadedGenes: readonly PgxOntologyZoneKGene[];
  readonly guidelines: readonly PgxOntologyGuideline[];
  readonly modifiers: readonly PgxOntologyGeneModifier[];
  readonly modifierSetId: string | null;
}

function sanitizeCell(cell: PgxOntologyZoneKCell): PgxOntologyZoneKCell {
  const verified = cell.verificationState === 'verified';
  return {
    when: { ...cell.when },
    ...(cell.whenPredicates !== undefined ? { whenPredicates: cell.whenPredicates } : {}),
    locator: { ...cell.locator },
    verificationState: cell.verificationState,
    verifiedBy: cell.verifiedBy,
    verifiedAt: cell.verifiedAt,
    disputeNote: cell.disputeNote,
    strength: cell.strength,
    recommendationText: verified ? cell.recommendationText : null,
    implication: verified ? cell.implication : null,
    origin: cell.origin,
  };
}

function decorateGuideline(guideline: PgxOntologyZoneKGuideline): PgxOntologyGuideline {
  const recommendations = guideline.recommendations.map(sanitizeCell);
  let verifiedCellCount = 0;
  let heldCellCount = 0;
  for (const cell of recommendations) {
    if (cell.verificationState === 'verified') verifiedCellCount += 1;
    else heldCellCount += 1;
  }
  return {
    id: guideline.id,
    title: guideline.title,
    drug: guideline.drug,
    rxcui: guideline.rxcui,
    guidelineVersion: guideline.guidelineVersion,
    cpicLevel: guideline.cpicLevel,
    context: guideline.context,
    genes: [...guideline.genes],
    supersedes: [...guideline.supersedes],
    externalRefs: guideline.externalRefs.map((ref): ExternalRef => ({ ...ref })),
    recommendations,
    verifiedCellCount,
    heldCellCount,
  };
}

function mapKnowledgeSetToResolved(knowledge: KnowledgeSet, geneModifiers: GeneModifierSet | undefined): ResolvedOntology {
  const loadedGenes: PgxOntologyZoneKGene[] = knowledge.allGeneMaps().map((map) => ({
    gene: map.gene,
    hgncId: map.hgncId ?? null,
    pharmvarVersion: map.pharmvarVersion ?? null,
    methodType: map.method?.type ?? null,
    copyNumberSupport: map.copyNumberSupport ?? null,
    phenotypes: [...map.phenotypes],
    alleleCount: map.alleles?.length ?? 0,
  }));

  const guidelines: PgxOntologyGuideline[] = knowledge.allGuidelines().map((g) =>
    decorateGuideline({
      id: g.id,
      title: g.title,
      drug: g.drug,
      rxcui: g.rxcui ?? null,
      guidelineVersion: g.guidelineVersion,
      cpicLevel: g.cpicLevel ?? null,
      context: g.context ?? null,
      genes: g.genes,
      supersedes: g.supersedes,
      externalRefs: g.externalRefs ?? [],
      recommendations: g.recommendations.map((row) => {
        const verification = row.verification;
        return {
          when: row.when,
          whenPredicates: row.whenPredicates ?? null,
          locator: row.locator,
          verificationState: verification.state,
          verifiedBy: verification.state === 'verified' ? verification.verifiedBy : null,
          verifiedAt: verification.state === 'verified' ? verification.verifiedAt : null,
          disputeNote: verification.state === 'disputed' ? verification.note : null,
          strength: row.strength,
          recommendationText: verification.state === 'verified' ? row.recommendationText : null,
          implication: verification.state === 'verified' ? (row.implication ?? null) : null,
          origin: row.origin ?? null,
        };
      }),
    }),
  );

  const modifiers: PgxOntologyGeneModifier[] = (geneModifiers?.allModifiers() ?? []).map((m) => ({
    listId: m.listId,
    ingredient: m.ingredient,
    rxcui: m.rxcui,
    gene: m.gene,
    hgncId: m.hgncId,
    effect: m.effect,
    strength: m.strength,
    source: m.source,
    sourceUrl: m.sourceUrl,
    sourceVersion: m.sourceVersion,
  }));

  return {
    source: 'memory-knowledge',
    knowledgeSet: {
      id: knowledge.id,
      mode: knowledge.mode,
      containsSynthetic: knowledge.containsSynthetic,
      projectedAt: null,
    },
    loadedGenes,
    guidelines,
    modifiers,
    modifierSetId: geneModifiers?.id ?? null,
  };
}

function buildGeneSummaries(loadedGenes: readonly PgxOntologyZoneKGene[], guidelines: readonly PgxOntologyGuideline[]): PgxOntologyGeneSummary[] {
  const allowlistedMap = new Map<string, string>(ALLOWLISTED_PGX_GENES.map((g) => [g.symbol, g.hgncId]));
  const loadedMap = new Map<string, PgxOntologyZoneKGene>(loadedGenes.map((g) => [g.gene, g]));
  const guidelineIdsByGene = new Map<string, string[]>();
  for (const guideline of guidelines) {
    for (const gene of guideline.genes) {
      const list = guidelineIdsByGene.get(gene) ?? [];
      list.push(guideline.id);
      guidelineIdsByGene.set(gene, list);
    }
  }

  const allSymbols = new Set<string>([...allowlistedMap.keys(), ...loadedMap.keys()]);
  return [...allSymbols]
    .sort((a, b) => a.localeCompare(b))
    .map((symbol) => {
      const allowlistedHgncId = allowlistedMap.get(symbol) ?? null;
      const loaded = loadedMap.get(symbol);
      return {
        symbol,
        allowlisted: allowlistedHgncId !== null,
        allowlistedHgncId,
        hgncId: loaded?.hgncId ?? null,
        pharmvarVersion: loaded?.pharmvarVersion ?? null,
        methodType: loaded?.methodType ?? null,
        copyNumberSupport: loaded?.copyNumberSupport ?? null,
        phenotypes: loaded?.phenotypes ?? [],
        alleleCount: loaded?.alleleCount ?? 0,
        guidelineIds: (guidelineIdsByGene.get(symbol) ?? []).sort(),
      };
    });
}

function buildTherapeuticClasses(guidelines: readonly PgxOntologyGuideline[]): PgxOntologyTherapeuticClass[] {
  const guidelinesByDrug = new Map<string, string[]>();
  for (const guideline of guidelines) {
    const key = guideline.drug.toLowerCase();
    const list = guidelinesByDrug.get(key) ?? [];
    list.push(guideline.id);
    guidelinesByDrug.set(key, list);
  }
  return BUNDLED_THERAPEUTIC_CLASSES.map((tc) => ({
    id: tc.id,
    label: tc.label,
    atcPrefix: tc.atcPrefix ?? null,
    sourceCitation: tc.sourceCitation,
    drugs: tc.drugs.map((drug) => ({
      rxcui: drug.rxcui,
      name: drug.name,
      displayName: drug.displayName,
      requiredGenesHint: drug.requiredGenesHint ? [...drug.requiredGenesHint] : [],
      guidelineIds: (guidelinesByDrug.get(drug.name.toLowerCase()) ?? []).sort(),
    })),
  }));
}

function matchesContext(context: GuidelineContext | null, query: PgxOntologyLookupQuery): boolean {
  if (query.indicationSystem !== undefined) {
    if (!context?.indication || context.indication.system !== query.indicationSystem) {
      return false;
    }
  }
  if (query.indicationCode !== undefined) {
    if (!context?.indication || context.indication.code.toLowerCase() !== query.indicationCode.toLowerCase()) {
      return false;
    }
  }
  if (query.population !== undefined) {
    if (!context?.population) return false;
    if (query.population !== 'all' && context.population !== 'all' && context.population !== query.population) {
      return false;
    }
    if (query.population === 'all' && context.population !== 'all') {
      return false;
    }
  }
  if (query.route !== undefined) {
    const wanted = query.route.toLowerCase();
    if (!context?.route || !context.route.some((r) => r.toLowerCase() === wanted)) {
      return false;
    }
  }
  return true;
}

@Injectable()
export class PgxOntologyService {
  constructor(
    private readonly repo: PgxOntologyRepository,
    @Optional() @Inject(LAB_KNOWLEDGE) private readonly labKnowledge?: KnowledgeSet,
    @Optional() @Inject(SYNTHETIC_KNOWLEDGE) private readonly syntheticKnowledge?: KnowledgeSet,
    @Optional() @Inject(GENE_MODIFIERS) private readonly geneModifiers?: GeneModifierSet,
  ) {}

  private async resolveOntology(): Promise<ResolvedOntology> {
    const snapshot = await this.repo.getActiveSnapshot();
    if (snapshot) {
      const modifiers: PgxOntologyGeneModifier[] =
        snapshot.modifiers.length > 0
          ? [...snapshot.modifiers]
          : (this.geneModifiers?.allModifiers() ?? []).map((m) => ({
              listId: m.listId,
              ingredient: m.ingredient,
              rxcui: m.rxcui,
              gene: m.gene,
              hgncId: m.hgncId,
              effect: m.effect,
              strength: m.strength,
              source: m.source,
              sourceUrl: m.sourceUrl,
              sourceVersion: m.sourceVersion,
            }));

      return {
        source: 'zone-k-postgres',
        knowledgeSet: {
          id: snapshot.knowledgeSetId,
          mode: snapshot.mode,
          containsSynthetic: snapshot.containsSynthetic,
          projectedAt: snapshot.projectedAt,
        },
        loadedGenes: snapshot.genes,
        guidelines: snapshot.guidelines.map(decorateGuideline),
        modifiers,
        modifierSetId: snapshot.modifiers.length > 0 ? (snapshot.modifierSetId ?? 'zone-k') : (this.geneModifiers?.id ?? null),
      };
    }

    const activeKnowledge = this.labKnowledge ?? this.syntheticKnowledge;
    if (activeKnowledge) {
      return mapKnowledgeSetToResolved(activeKnowledge, this.geneModifiers);
    }

    const modifiers: PgxOntologyGeneModifier[] = (this.geneModifiers?.allModifiers() ?? []).map((m) => ({
      listId: m.listId,
      ingredient: m.ingredient,
      rxcui: m.rxcui,
      gene: m.gene,
      hgncId: m.hgncId,
      effect: m.effect,
      strength: m.strength,
      source: m.source,
      sourceUrl: m.sourceUrl,
      sourceVersion: m.sourceVersion,
    }));

    return {
      source: 'baseline-only',
      knowledgeSet: null,
      loadedGenes: [],
      guidelines: [],
      modifiers,
      modifierSetId: this.geneModifiers?.id ?? null,
    };
  }

  async getOverview(): Promise<PgxOntologyOverview> {
    const resolved = await this.resolveOntology();
    const genes = buildGeneSummaries(resolved.loadedGenes, resolved.guidelines);
    const therapeuticClasses = buildTherapeuticClasses(resolved.guidelines);
    let verifiedCells = 0;
    let heldCells = 0;
    for (const guideline of resolved.guidelines) {
      verifiedCells += guideline.verifiedCellCount;
      heldCells += guideline.heldCellCount;
    }

    return {
      source: resolved.source,
      knowledgeSet: resolved.knowledgeSet,
      geneModifiers: {
        id: resolved.modifierSetId,
        count: resolved.modifiers.length,
        entries: resolved.modifiers,
      },
      counts: {
        allowlistedGenes: ALLOWLISTED_PGX_GENES.length,
        loadedGenes: resolved.loadedGenes.length,
        therapeuticClasses: therapeuticClasses.length,
        guidelines: resolved.guidelines.length,
        verifiedCells,
        heldCells,
        modifiers: resolved.modifiers.length,
      },
      genes,
      therapeuticClasses,
    };
  }

  async lookup(query: PgxOntologyLookupQuery): Promise<PgxOntologyLookupResult> {
    const resolved = await this.resolveOntology();
    const allGenes = buildGeneSummaries(resolved.loadedGenes, resolved.guidelines);
    const allClasses = buildTherapeuticClasses(resolved.guidelines);

    let matchedClasses = allClasses;
    if (query.therapeuticClass !== undefined) {
      matchedClasses = allClasses.filter((tc) => tc.id === query.therapeuticClass);
    }
    if (query.drug !== undefined) {
      const needle = query.drug.toLowerCase();
      matchedClasses = matchedClasses.filter((tc) => tc.drugs.some((d) => d.name.toLowerCase().includes(needle)));
    }
    if (query.rxcui !== undefined) {
      matchedClasses = matchedClasses.filter((tc) => tc.drugs.some((d) => d.rxcui === query.rxcui));
    }
    if (query.gene !== undefined) {
      const geneUpper = query.gene.toUpperCase();
      const drugsForGene = new Set(resolved.guidelines.filter((g) => g.genes.some((gg) => gg.toUpperCase() === geneUpper)).map((g) => g.drug.toLowerCase()));
      matchedClasses = matchedClasses.filter((tc) =>
        tc.drugs.some((d) => d.requiredGenesHint.some((h) => h.toUpperCase() === geneUpper) || drugsForGene.has(d.name.toLowerCase())),
      );
    }

    const classDrugNames = query.therapeuticClass !== undefined ? new Set(matchedClasses.flatMap((tc) => tc.drugs.map((d) => d.name.toLowerCase()))) : null;

    let guidelines = resolved.guidelines.filter((g) => {
      if (classDrugNames !== null && !classDrugNames.has(g.drug.toLowerCase())) return false;
      if (query.drug !== undefined && !g.drug.toLowerCase().includes(query.drug.toLowerCase())) return false;
      if (query.rxcui !== undefined && g.rxcui !== query.rxcui) return false;
      if (query.gene !== undefined && !g.genes.some((gg) => gg.toUpperCase() === query.gene!.toUpperCase())) {
        return false;
      }
      if (!matchesContext(g.context, query)) return false;
      return true;
    });

    if (query.phenotype !== undefined) {
      const phenoLower = query.phenotype.toLowerCase();
      guidelines = guidelines
        .map((g) => {
          const matchingCells = g.recommendations.filter((cell) => Object.values(cell.when).some((val) => val.toLowerCase().includes(phenoLower)));
          return decorateGuideline({ ...g, recommendations: matchingCells });
        })
        .filter((g) => g.recommendations.length > 0);
    }

    const matchedGeneSet = new Set<string>(guidelines.flatMap((g) => g.genes));
    const genes = allGenes.filter((g) => {
      if (query.gene !== undefined) return g.symbol.toUpperCase() === query.gene.toUpperCase();
      if (
        query.drug !== undefined ||
        query.rxcui !== undefined ||
        query.therapeuticClass !== undefined ||
        query.indicationCode !== undefined ||
        query.indicationSystem !== undefined
      ) {
        return matchedGeneSet.has(g.symbol);
      }
      if (query.phenotype !== undefined) {
        const phenoLower = query.phenotype.toLowerCase();
        return g.phenotypes.some((p) => p.toLowerCase().includes(phenoLower)) || matchedGeneSet.has(g.symbol);
      }
      return true;
    });

    const modifiers = resolved.modifiers.filter((m) => {
      if (query.gene !== undefined && m.gene.toUpperCase() !== query.gene.toUpperCase()) return false;
      if (query.drug !== undefined && !m.ingredient.toLowerCase().includes(query.drug.toLowerCase())) return false;
      if (query.rxcui !== undefined && m.rxcui !== query.rxcui) return false;
      return true;
    });

    return {
      source: resolved.source,
      knowledgeSetId: resolved.knowledgeSet?.id ?? null,
      query,
      therapeuticClasses: matchedClasses,
      genes,
      guidelines,
      modifiers,
    };
  }
}
