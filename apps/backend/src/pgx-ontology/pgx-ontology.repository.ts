import { Injectable } from '@nestjs/common';
import type { CopyNumberSupportConfig, CpicStrength, ExternalRef, GuidelineContext } from '@telesphoros/cpic-schema';
import { Database } from '../db/database';

export interface PgxOntologyZoneKCell {
  readonly when: Readonly<Record<string, string>>;
  readonly locator: { readonly table: string; readonly row: string; readonly column?: string };
  readonly verificationState: 'verified' | 'unverified' | 'disputed';
  readonly verifiedBy: string | null;
  readonly verifiedAt: string | null;
  readonly disputeNote: string | null;
  readonly strength: CpicStrength | string;
  readonly recommendationText: string | null;
  readonly implication: string | null;
  readonly origin: string | null;
}

export interface PgxOntologyZoneKGene {
  readonly gene: string;
  readonly hgncId: string | null;
  readonly pharmvarVersion: string | null;
  readonly methodType: 'diplotype-table' | 'function-pair' | 'activity-score' | 'allele-carrier' | 'quantitative-activity' | null;
  readonly copyNumberSupport: CopyNumberSupportConfig | null;
  readonly phenotypes: readonly string[];
  readonly alleleCount: number;
}

export interface PgxOntologyZoneKGuideline {
  readonly id: string;
  readonly title: string;
  readonly drug: string;
  readonly rxcui: string | null;
  readonly guidelineVersion: string;
  readonly cpicLevel: string | null;
  readonly context: GuidelineContext | null;
  readonly genes: readonly string[];
  readonly supersedes: readonly string[];
  readonly externalRefs: readonly ExternalRef[];
  readonly recommendations: readonly PgxOntologyZoneKCell[];
}

export interface PgxOntologyGeneModifier {
  readonly listId: string;
  readonly ingredient: string;
  readonly rxcui: string;
  readonly gene: string;
  readonly hgncId: string;
  readonly effect: 'inhibitor' | 'inducer';
  readonly strength: 'strong' | 'moderate';
  readonly source: string;
  readonly sourceUrl: string;
  readonly sourceVersion: string;
}

export interface PgxOntologyZoneKSnapshot {
  readonly knowledgeSetId: string;
  readonly mode: 'production' | 'non-production';
  readonly containsSynthetic: boolean;
  readonly projectedAt: string;
  readonly genes: readonly PgxOntologyZoneKGene[];
  readonly guidelines: readonly PgxOntologyZoneKGuideline[];
  readonly modifiers: readonly PgxOntologyGeneModifier[];
}

export abstract class PgxOntologyRepository {
  abstract getActiveSnapshot(): Promise<PgxOntologyZoneKSnapshot | null>;
}

@Injectable()
export class NoopPgxOntologyRepository extends PgxOntologyRepository {
  async getActiveSnapshot(): Promise<PgxOntologyZoneKSnapshot | null> {
    return null;
  }
}

interface KnowledgeSetRow extends Record<string, unknown> {
  id: string;
  mode: 'production' | 'non-production';
  contains_synthetic: boolean;
  projected_at: Date | string;
}

interface KnowledgeGeneRow extends Record<string, unknown> {
  gene: string;
  hgnc_id: string | null;
  pharmvar_version: string | null;
  method_type: PgxOntologyZoneKGene['methodType'];
  copy_number_support: CopyNumberSupportConfig | null;
  phenotypes: string[];
  allele_count: number;
}

interface KnowledgeGuidelineRow extends Record<string, unknown> {
  guideline_id: string;
  drug: string;
  rxcui: string | null;
  guideline_version: string;
  title: string;
  genes: string[];
  supersedes: string[];
  cpic_level: string | null;
  context: GuidelineContext | null;
  external_refs: ExternalRef[] | null;
}

interface KnowledgeCellRow extends Record<string, unknown> {
  guideline_id: string;
  when_phenotypes: Record<string, string>;
  strength: string;
  verification_state: 'verified' | 'unverified' | 'disputed';
  origin: string | null;
  locator: { table: string; row: string; column?: string };
  recommendation_text: string | null;
  implication: string | null;
}

interface KnowledgeModifierRow extends Record<string, unknown> {
  list_id: string;
  ingredient: string;
  rxcui: string;
  gene: string;
  hgnc_id: string;
  effect: 'inhibitor' | 'inducer';
  strength: 'strong' | 'moderate';
  provenance: { source?: string; sourceUrl?: string; sourceVersion?: string };
}

@Injectable()
export class PostgresPgxOntologyRepository extends PgxOntologyRepository {
  constructor(private readonly db: Database) {
    super();
  }

  async getActiveSnapshot(): Promise<PgxOntologyZoneKSnapshot | null> {
    return this.db.withCatalog(async (client) => {
      const setRes = await client.query<KnowledgeSetRow>(
        `SELECT id, mode, contains_synthetic, projected_at
           FROM knowledge_sets
          ORDER BY projected_at DESC, id DESC
          LIMIT 1`,
      );
      const setRow = setRes.rows[0];
      if (!setRow) return null;

      const geneRes = await client.query<KnowledgeGeneRow>(
        `SELECT g.gene,
                g.hgnc_id,
                g.pharmvar_version,
                g.method_type,
                g.copy_number_support,
                g.phenotypes,
                COALESCE(a.allele_count, 0)::int AS allele_count
           FROM knowledge_genes g
           LEFT JOIN (
             SELECT knowledge_set_id, gene, COUNT(*)::int AS allele_count
               FROM knowledge_alleles
              GROUP BY knowledge_set_id, gene
           ) a
             ON a.knowledge_set_id = g.knowledge_set_id
            AND a.gene = g.gene
          WHERE g.knowledge_set_id = $1
          ORDER BY g.gene ASC`,
        [setRow.id],
      );

      const guidelineRes = await client.query<KnowledgeGuidelineRow>(
        `SELECT guideline_id,
                drug,
                rxcui,
                guideline_version,
                title,
                genes,
                supersedes,
                cpic_level,
                context,
                external_refs
           FROM knowledge_guidelines
          WHERE knowledge_set_id = $1
          ORDER BY drug ASC, guideline_id ASC`,
        [setRow.id],
      );

      const cellRes = await client.query<KnowledgeCellRow>(
        `SELECT guideline_id,
                when_phenotypes,
                strength,
                verification_state,
                origin,
                locator,
                CASE WHEN verification_state = 'verified' THEN recommendation_text ELSE NULL END AS recommendation_text,
                CASE WHEN verification_state = 'verified' THEN implication ELSE NULL END AS implication
           FROM knowledge_recommendation_cells
          WHERE knowledge_set_id = $1
          ORDER BY guideline_id ASC, cell_ordinal ASC`,
        [setRow.id],
      );

      const cellsByGuideline = new Map<string, PgxOntologyZoneKCell[]>();
      for (const row of cellRes.rows) {
        const verified = row.verification_state === 'verified';
        const cell: PgxOntologyZoneKCell = {
          when: row.when_phenotypes,
          locator: row.locator,
          verificationState: row.verification_state,
          verifiedBy: null,
          verifiedAt: null,
          disputeNote: null,
          strength: row.strength,
          recommendationText: verified ? row.recommendation_text : null,
          implication: verified ? row.implication : null,
          origin: row.origin,
        };
        const list = cellsByGuideline.get(row.guideline_id) ?? [];
        list.push(cell);
        cellsByGuideline.set(row.guideline_id, list);
      }

      const modSetRes = await client.query<{ modifier_set_id: string }>(
        `SELECT modifier_set_id
           FROM knowledge_gene_modifiers
          GROUP BY modifier_set_id
          ORDER BY modifier_set_id DESC
          LIMIT 1`,
      );
      const modifierSetId = modSetRes.rows[0]?.modifier_set_id;
      const modifiers: PgxOntologyGeneModifier[] = [];
      if (modifierSetId) {
        const modRes = await client.query<KnowledgeModifierRow>(
          `SELECT list_id, ingredient, rxcui, gene, hgnc_id, effect, strength, provenance
             FROM knowledge_gene_modifiers
            WHERE modifier_set_id = $1
            ORDER BY rxcui ASC, gene ASC`,
          [modifierSetId],
        );
        for (const mod of modRes.rows) {
          modifiers.push({
            listId: mod.list_id,
            ingredient: mod.ingredient,
            rxcui: mod.rxcui,
            gene: mod.gene,
            hgncId: mod.hgnc_id,
            effect: mod.effect,
            strength: mod.strength,
            source: mod.provenance?.source ?? 'unknown',
            sourceUrl: mod.provenance?.sourceUrl ?? '',
            sourceVersion: mod.provenance?.sourceVersion ?? '',
          });
        }
      }

      return {
        knowledgeSetId: setRow.id,
        mode: setRow.mode,
        containsSynthetic: setRow.contains_synthetic,
        projectedAt: setRow.projected_at instanceof Date ? setRow.projected_at.toISOString() : String(setRow.projected_at),
        genes: geneRes.rows.map((g) => ({
          gene: g.gene,
          hgncId: g.hgnc_id,
          pharmvarVersion: g.pharmvar_version,
          methodType: g.method_type,
          copyNumberSupport: g.copy_number_support ?? null,
          phenotypes: Array.isArray(g.phenotypes) ? g.phenotypes : [],
          alleleCount: Number(g.allele_count ?? 0),
        })),
        guidelines: guidelineRes.rows.map((g) => ({
          id: g.guideline_id,
          title: g.title,
          drug: g.drug,
          rxcui: g.rxcui,
          guidelineVersion: g.guideline_version,
          cpicLevel: g.cpic_level,
          context: g.context ?? null,
          genes: g.genes,
          supersedes: g.supersedes,
          externalRefs: Array.isArray(g.external_refs) ? g.external_refs : [],
          recommendations: cellsByGuideline.get(g.guideline_id) ?? [],
        })),
        modifiers,
      };
    });
  }
}
