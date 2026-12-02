import type { GenomicCheck, GenomicGene, GenomicProfileDto } from '@telesphoros/shared-types';
import { citationView } from '@/lib/citationView';
import { drugName } from '@/lib/genomicProfileDrugs';
import { awaitingLine, checkSentence, geneValue, noticeSentence, PROFILE_WORDS, summaryLine, WORD_LABELS } from '@/lib/genomicProfileWords';
import { PGX_EXPORT_WORDS } from '@/lib/pgxExportWords';
import { showsWording } from '@/lib/resultStatus';

const WORD_SORT_ORDER: Readonly<Record<GenomicCheck['word'], number>> = {
  review: 0,
  held: 1,
  'no-recommendation': 2,
  'no-guideline-loaded': 3,
};

function formatCitationBrief(citation: unknown): string | null {
  const view = citationView(citation);
  if (!view) return null;
  const parts: string[] = [];
  if (view.guideline) parts.push(`${view.guideline}${view.version ? ` v${view.version}` : ''}`);
  const loc = view.location ? [view.location.table, view.location.row, view.location.column].filter(Boolean).join(', ') : '';
  if (loc) parts.push(loc);
  return parts.length > 0 ? parts.join(' — ') : null;
}

function geneDiplotype(gene: GenomicGene): string | null {
  const source = gene.sources.find((item) => item.diplotype !== null);
  return source?.diplotype ?? null;
}

/** Deterministic clinician-facing gene line for SBAR background. */
export function formatSbarGeneLine(gene: GenomicGene): string {
  if (gene.status === 'conflict') {
    return `${gene.gene}: Conflict between confirmed reports (requires clinician review)`;
  }
  if (gene.status !== 'resolved') {
    return `${gene.gene}: ${PROFILE_WORDS.notResolved}`;
  }
  const value = geneValue(gene);
  const diplotype = geneDiplotype(gene);
  if (value && diplotype) return `${gene.gene}: ${value} (${diplotype})`;
  if (value) return `${gene.gene}: ${value}`;
  if (diplotype) return `${gene.gene}: ${diplotype}`;
  return `${gene.gene}: ${PROFILE_WORDS.notResolved}`;
}

/** Deterministic plain-language gene line for the Patient PGx Wallet Card. */
export function formatWalletGeneLine(gene: GenomicGene): string {
  if (gene.status === 'conflict') {
    return `${gene.gene}: ${PGX_EXPORT_WORDS.walletNeedsReviewConflict}`;
  }
  if (gene.status !== 'resolved') {
    return `${gene.gene}: ${PGX_EXPORT_WORDS.walletNeedsReviewHeld}`;
  }
  const value = geneValue(gene);
  const diplotype = geneDiplotype(gene);
  if (value && diplotype) return `${gene.gene}: ${value} (${diplotype})`;
  if (value) return `${gene.gene}: ${value}`;
  if (diplotype) return `${gene.gene}: ${diplotype}`;
  return `${gene.gene}: ${PGX_EXPORT_WORDS.walletNeedsReviewHeld}`;
}

function medicationDisplayName(check: Pick<GenomicCheck, 'rxcui' | 'name'>): string {
  return check.name ?? drugName(check.rxcui) ?? check.rxcui;
}

/**
 * Spec 060: deterministic, paste-ready Prescriber SBAR Consult Summary built strictly from `GenomicProfileDto`.
 * Preserves verbatim CPIC guidance, citations, holds, conflicts, `knowledgeChanged` notices, and FDA strong/moderate modifiers.
 */
export function formatSbarConsultSummary(profile: GenomicProfileDto): string {
  const lines: string[] = [PGX_EXPORT_WORDS.sbarTitle, PGX_EXPORT_WORDS.sbarBanner, ''];

  // S — Situation
  lines.push(PGX_EXPORT_WORDS.sbarSituation);
  lines.push(`- ${summaryLine(profile)}`);
  const awaiting = awaitingLine(profile.awaitingLinkReview.length);
  if (awaiting) lines.push(`- ${awaiting}`);
  if (profile.capped) lines.push(`- ${PROFILE_WORDS.capped}`);
  lines.push('');

  // B — Background
  lines.push(PGX_EXPORT_WORDS.sbarBackground);
  if (profile.genes.length === 0) {
    lines.push(`- ${PROFILE_WORDS.noGenes}`);
  } else {
    for (const gene of profile.genes) {
      lines.push(`- ${formatSbarGeneLine(gene)}`);
    }
  }
  lines.push('');

  // A — Assessment
  lines.push(PGX_EXPORT_WORDS.sbarAssessment);
  if (!profile.modifierLists?.loaded) {
    lines.push(`- ${PGX_EXPORT_WORDS.sbarModifiersNotLoaded}`);
  }
  if (profile.medications.length === 0) {
    lines.push(`- ${PROFILE_WORDS.noMedications}`);
  } else {
    const ordered = [...profile.medications].sort((a, b) => WORD_SORT_ORDER[a.word] - WORD_SORT_ORDER[b.word]);
    for (const check of ordered) {
      const name = medicationDisplayName(check);
      lines.push(`- ${name} — ${WORD_LABELS[check.word]}`);
      const sentence = checkSentence(check);
      if (sentence) {
        lines.push(`  ${sentence.message}${sentence.nextStep ? ` ${sentence.nextStep}` : ''}`);
      }
      for (const result of check.results.filter(showsWording)) {
        if (result.recommendationText) lines.push(`  CPIC recommendation: "${result.recommendationText}"`);
        if (result.strength) lines.push(`  Strength: ${result.strength}`);
        const cite = formatCitationBrief(result.citation);
        if (cite) lines.push(`  Source: ${cite}`);
      }
      if (check.contextNotices && check.contextNotices.length > 0) {
        for (const notice of check.contextNotices) {
          lines.push(`  Context notice: ${noticeSentence(notice, 'row', check.rxcui)}`);
        }
      }
      if (check.knowledgeChanged) {
        lines.push(`  Guidelines changed since this result was made.`);
      }
    }
  }
  lines.push('');

  // R — Next steps
  lines.push(PGX_EXPORT_WORDS.sbarRecommendation);
  const hasHoldOrConflict =
    profile.awaitingLinkReview.length > 0 || profile.genes.some((gene) => gene.status !== 'resolved') || profile.medications.some((med) => med.word === 'held' || med.conflict);
  if (hasHoldOrConflict) {
    lines.push(`- ${PGX_EXPORT_WORDS.sbarNextStepHold}`);
  }
  lines.push(`- ${PGX_EXPORT_WORDS.sbarNextStepDefault}`);
  lines.push('');
  lines.push('Not approved for clinical use.');
  return lines.join('\n');
}

/**
 * Spec 060: deterministic plain-language Patient PGx Wallet Card text summary.
 */
export function formatPatientWalletText(profile: GenomicProfileDto): string {
  const lines: string[] = [PGX_EXPORT_WORDS.walletTitle, PGX_EXPORT_WORDS.walletBanner, ''];

  lines.push(`${PGX_EXPORT_WORDS.walletGenesHeading}:`);
  if (profile.genes.length === 0) {
    lines.push(`- ${PROFILE_WORDS.noGenes}`);
  } else {
    for (const gene of profile.genes) {
      lines.push(`- ${formatWalletGeneLine(gene)}`);
    }
  }
  lines.push('');

  const flaggedMeds = profile.medications.filter((med) => med.word === 'review' || med.word === 'held');
  lines.push(`${PGX_EXPORT_WORDS.walletMedsHeading}:`);
  if (flaggedMeds.length === 0) {
    lines.push(`- ${PGX_EXPORT_WORDS.walletNoFlaggedMeds}`);
  } else {
    for (const med of flaggedMeds) {
      lines.push(`- ${medicationDisplayName(med)} (${WORD_LABELS[med.word]})`);
    }
  }
  lines.push('');

  const awaiting = awaitingLine(profile.awaitingLinkReview.length);
  if (awaiting) {
    lines.push(awaiting);
    lines.push('');
  }

  lines.push(PGX_EXPORT_WORDS.walletAdvice);
  lines.push(PGX_EXPORT_WORDS.walletShareNote);
  return lines.join('\n');
}
