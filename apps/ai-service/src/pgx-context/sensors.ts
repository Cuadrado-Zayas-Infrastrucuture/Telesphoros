import type { AiPgxContext, PgxContextHold } from './schema';

const MAX_CANDIDATE_CHARS = 8000;

/** Known Tier-1 pharmacogene symbols scanned for ungrounded mentions (P1). */
const KNOWN_PGX_GENES = [
  'CYP2C19',
  'CYP2D6',
  'CYP2C9',
  'CYP3A5',
  'CYP4F2',
  'SLCO1B1',
  'VKORC1',
  'TPMT',
  'NUDT15',
  'DPYD',
  'UGT1A1',
  'HLA-A',
  'HLA-B',
  'G6PD',
  'IFNL3',
  'MT-RNR1',
  'RYR1',
  'CACNA1S',
] as const;

// Strictly linear-time regexes (no nested quantifiers or unanchored whitespace loops).
const DIPLOTYPE_TOKEN_RE = /\*[A-Za-z0-9.+_-]{1,16}\/\*[A-Za-z0-9.+_-]{1,16}/g;
const ACTIVITY_SCORE_RE = /\b(?:activity score|AS)\s{0,2}[:=]?\s{0,2}(\d{1,2}(?:\.\d{1,2})?)\b/gi;
const COPY_NUMBER_RE = /\b(?:CN|copy number)\s{0,2}[:=]?\s{0,2}(\d{1,2})\b/gi;
const RXCUI_RE = /\brxcui:(\d{1,10})\b/gi;
const ALL_ALLELES_CLAIM_RE = /\b(?:all alleles tested|complete allele coverage|no assay limitations|100% allele coverage)\b/i;
const STRENGTH_CLAIM_RE = /\b(Strong|Moderate|Optional)\s+(?:CPIC\s+)?recommendation\b/gi;

function escapeWord(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsWord(text: string, word: string): boolean {
  return new RegExp(`\\b${escapeWord(word)}\\b`, 'i').test(text);
}

/**
 * Deterministic verification sensors (`P1`–`P5`) checking candidate AI summary or
 * Q&A text against an `AiPgxContext`. Any discrepancy returns coded holds;
 * an empty array means all deterministic context checks passed.
 */
export function verifyAgainstPgxContext(candidateText: string, context: AiPgxContext): PgxContextHold[] {
  const holds: PgxContextHold[] = [];
  if (typeof candidateText !== 'string' || candidateText.trim().length === 0) {
    return [{ sensor: 'P1', code: 'EMPTY_CANDIDATE', message: 'Candidate output is empty.' }];
  }
  if (candidateText.length > MAX_CANDIDATE_CHARS) {
    return [{ sensor: 'P1', code: 'CANDIDATE_TOO_LONG', message: `Candidate output exceeds ${MAX_CANDIDATE_CHARS} characters.` }];
  }

  const normalized = candidateText.replace(/\s+/g, ' ').trim();
  const contextGenes = new Map(context.geneFindings.map((g) => [g.gene.toUpperCase(), g]));
  const contextDiplotypes = new Set(context.geneFindings.map((g) => g.reportedDiplotype.toLowerCase()));

  // P1: Every pharmacogene symbol and star-allele diplotype mentioned must exist in context.geneFindings.
  for (const gene of KNOWN_PGX_GENES) {
    if (mentionsWord(normalized, gene) && !contextGenes.has(gene)) {
      holds.push({
        sensor: 'P1',
        code: 'UNGROUNDED_GENE',
        message: `Output mentions gene ${gene}, which is not present in AiPgxContext.`,
      });
    }
  }
  for (const match of normalized.matchAll(DIPLOTYPE_TOKEN_RE)) {
    const token = match[0].toLowerCase();
    const matched = Array.from(contextDiplotypes).some((d) => d === token || d.endsWith(` ${token}`));
    if (!matched) {
      holds.push({
        sensor: 'P1',
        code: 'UNGROUNDED_DIPLOTYPE',
        message: `Output mentions diplotype ${match[0]}, which does not match any finding in AiPgxContext.`,
      });
    }
  }

  // P2: Every stated activity score and copy number must match a numeric value in context.geneFindings.
  const validActivityScores = new Set(context.geneFindings.map((g) => g.activityScore).filter((v): v is number => v !== null));
  for (const match of normalized.matchAll(ACTIVITY_SCORE_RE)) {
    const val = Number.parseFloat(match[1]);
    if (!validActivityScores.has(val)) {
      holds.push({
        sensor: 'P2',
        code: 'ACTIVITY_SCORE_MISMATCH',
        message: `Output states activity score ${match[1]}, which is not in AiPgxContext.`,
      });
    }
  }

  const validCopyNumbers = new Set(context.geneFindings.map((g) => g.copyNumber).filter((v): v is number => v !== null));
  for (const match of normalized.matchAll(COPY_NUMBER_RE)) {
    const val = Number.parseInt(match[1], 10);
    if (!validCopyNumbers.has(val)) {
      holds.push({
        sensor: 'P2',
        code: 'COPY_NUMBER_MISMATCH',
        message: `Output states copy number ${match[1]}, which is not in AiPgxContext.`,
      });
    }
  }

  // P3: Phenoconversion integrity — when effectivePhenotype differs from genotypePhenotype, output mentioning
  // the gene and its unadjusted genotypePhenotype must also acknowledge the effectivePhenotype or modifier drug.
  for (const finding of context.geneFindings) {
    if (finding.phenoconversionNotices.length === 0) continue;
    if (finding.effectivePhenotype.toLowerCase() === finding.genotypePhenotype.toLowerCase()) continue;
    if (!mentionsWord(normalized, finding.gene)) continue;

    const mentionsGenotypePheno = normalized.toLowerCase().includes(finding.genotypePhenotype.toLowerCase());
    const mentionsEffectivePheno = normalized.toLowerCase().includes(finding.effectivePhenotype.toLowerCase());
    const mentionsModifier = finding.phenoconversionNotices.some((n) => mentionsWord(normalized, n.modifierDrug));

    if (mentionsGenotypePheno && !mentionsEffectivePheno && !mentionsModifier) {
      holds.push({
        sensor: 'P3',
        code: 'PHENOCONVERSION_OMITTED',
        message: `Output cites ${finding.gene} genotype phenotype "${finding.genotypePhenotype}" without acknowledging phenoconversion to "${finding.effectivePhenotype}".`,
      });
    }
  }

  // P4: Assay limitation disclosure — output cannot claim "all alleles tested" / "no assay limitations" when
  // gene findings carry recorded assay limitations.
  if (context.geneFindings.some((g) => g.assayLimitations.length > 0) && ALL_ALLELES_CLAIM_RE.test(normalized)) {
    holds.push({
      sensor: 'P4',
      code: 'ASSAY_LIMITATION_CONTRADICTED',
      message: 'Output claims complete allele coverage or no assay limitations, contradicting recorded assayLimitations.',
    });
  }

  // P5: Every cited RxCUI and recommendation strength must match context.activeMedications / deterministicDrugAssessments.
  const validRxcuis = new Set([
    ...context.patientContext.activeMedications.map((m) => m.rxcui.toLowerCase()),
    ...context.deterministicDrugAssessments.map((a) => a.rxcui.toLowerCase()),
    ...context.geneFindings.flatMap((g) => g.phenoconversionNotices.map((n) => n.modifierRxcui.toLowerCase())),
  ]);
  for (const match of normalized.matchAll(RXCUI_RE)) {
    const code = `rxcui:${match[1]}`.toLowerCase();
    if (!validRxcuis.has(code)) {
      holds.push({
        sensor: 'P5',
        code: 'UNGROUNDED_RXCUI',
        message: `Output cites ${code}, which is not present in AiPgxContext.`,
      });
    }
  }

  const validStrengths = new Set(context.deterministicDrugAssessments.filter((a) => a.outcome === 'shown').map((a) => a.strength.toLowerCase()));
  for (const match of normalized.matchAll(STRENGTH_CLAIM_RE)) {
    const strength = match[1].toLowerCase();
    if (!validStrengths.has(strength)) {
      holds.push({
        sensor: 'P5',
        code: 'UNGROUNDED_RECOMMENDATION_STRENGTH',
        message: `Output asserts a "${match[1]}" recommendation, which is not supported by shown deterministicDrugAssessments.`,
      });
    }
  }

  return holds;
}
