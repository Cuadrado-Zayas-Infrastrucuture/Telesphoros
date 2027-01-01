import { alleleNameSchema, type CopyNumberSupportConfig, type GeneInput, hasAtMostTwoDecimals, parseCopyNumberAllele, splitDiplotype } from '@telesphoros/cpic-schema';
import { reconcileStructured } from '../patient-identity/structured-reconciliation';
import type { StoredStructuredRevision, StructuredSnapshot } from '../storage/structured-revisions.repository';
import type { StructuredHoldCode } from './structured-hold-codes';

/** A gene's phenotype as the laboratory reported it, used as the engine's input (spec 044 K2-D2); stored in the evaluation's binding. */
export interface LabPhenotypeSource {
  findingId: string;
  gene: string;
  translationVersion: string;
}

export type StructuredAssessmentPlan =
  /** Nothing is stored: the evidence is not what the reviewer saw, or this revision is not the one under review. */
  | { kind: 'refused'; reason: 'not-recorded' | 'source-changed' | 'superseded' }
  /** Stored as a held evaluation with no result. `detail` names codes only, never a value from the report. */
  | { kind: 'held'; revision: StoredStructuredRevision; holdCode: StructuredHoldCode; detail: string[]; sourceConflicts?: { revisionIds: string[]; resolutionId: string | null }[] }
  | { kind: 'ready'; revision: StoredStructuredRevision; geneInputs: GeneInput[]; reviewIds: string[]; sourceResolutionIds: string[]; labPhenotypes: LabPhenotypeSource[] };

/**
 * What the plan reads from the loaded knowledge: a gene's map, to tell a phenotype-only map (no alleles, no method),
 * Schema 1.4 carrier/activity mapping methods, copy-number support, and canonical terms.
 */
export interface PlanKnowledge {
  gene(symbol: string): { phenotypes: readonly string[]; alleles?: unknown; method?: unknown; copyNumberSupport?: CopyNumberSupportConfig } | undefined;
}

const ELIGIBLE_STATUS = new Set(['final', 'amended', 'corrected']);

function methodTypeOf(map: ReturnType<PlanKnowledge['gene']>): string | undefined {
  if (!map || typeof map.method !== 'object' || map.method === null) return undefined;
  const candidate = (map.method as { type?: unknown }).type;
  return typeof candidate === 'string' ? candidate : undefined;
}

function supportsCopyNumberDiplotype(value: string, copyNumber: number, support?: CopyNumberSupportConfig): boolean {
  if (!support || copyNumber < 2) return false;
  const parts = splitDiplotype(value);
  if (!parts) return false;
  let totalCopies = 0;
  for (const side of parts) {
    const parsed = parseCopyNumberAllele(side);
    const copies = parsed ? parsed.copies : 1;
    if (copies < 1 || copies > support.maxCopies) return false;
    totalCopies += copies;
  }
  return totalCopies === copyNumber;
}

/**
 * Decides what a stored structured revision may be assessed on. Pure: the same snapshot and knowledge give the same plan. It never infers: a finding
 * that is unreviewed, rejected, uncertain or not tested stops the whole revision. A finding's gene is read from its resolved diplotype, or (when the
 * loaded knowledge map explicitly supports Schema 1.4 copy-number diplotypes, allele-carrier calls with an explicit carrierState, or quantitative enzyme
 * activity measurements) from the corresponding typed call. The one phenotype exception (spec 044, decision K2-D2) is a gene whose loaded map is
 * phenotype-only, so has no mapping to use: then the laboratory's phenotype is the input, and only if it is exactly one of the map's terms (no
 * translation, no case folding); anything else holds the revision. Holds are ranked: a conflict first (nothing about the sources is settled), then
 * findings no second person has accepted, then an unsupported kind of source, then findings that are uncertain.
 */
export function planStructuredAssessment(
  tenantId: string,
  report: { id: string; patientId: string },
  snapshot: StructuredSnapshot,
  knowledge?: PlanKnowledge,
): StructuredAssessmentPlan {
  const revision = snapshot.revisions.find((r) => r.reportId === report.id);
  if (!revision || revision.patientId !== report.patientId) return { kind: 'refused', reason: 'not-recorded' };

  const reconciliation = reconcileStructured(tenantId, report.patientId, snapshot);
  const { state, reasons } = reconciliation.disposition(revision);
  if (state === 'superseded') return { kind: 'refused', reason: 'superseded' };
  const { laboratoryReport: lab } = revision;
  const conflicts = reconciliation.conflicts.filter((c) => c.laboratoryId === lab.laboratoryId && c.seriesId === lab.seriesId);
  if (state === 'held') {
    if (reasons.includes('source-or-review-changed')) return { kind: 'refused', reason: 'source-changed' };
    const onlyStatus = reasons.length > 0 && reasons.every((r) => r === 'latest-status-ineligible');
    // Different sets can produce the same hold code. A retry must never return a historical hold for a new conflict.
    const sourceConflicts = conflicts.map((c) => ({ revisionIds: c.revisionIds, resolutionId: c.resolution?.id ?? null }));
    return { kind: 'held', revision, holdCode: onlyStatus ? 'unsupported-source' : 'source-conflict', detail: reasons, sourceConflicts };
  }

  // Every check below reads "each finding is ...", which an empty list passes: a report with no findings would be assessed with no person having reviewed anything.
  if (lab.findings.length === 0) return { kind: 'held', revision, holdCode: 'unsupported-source', detail: ['no-findings'] };
  const decisions = lab.findings.map((f) => ({ finding: f, review: snapshot.reviews.find((x) => x.revisionId === revision.id && x.findingId === f.id) }));
  const notAccepted = decisions.filter((d) => !d.review || d.review.decision === 'held');
  if (notAccepted.length > 0)
    return { kind: 'held', revision, holdCode: 'findings-not-reviewed', detail: notAccepted.map((d) => `${d.finding.id}:${d.review ? 'held' : 'unreviewed'}`) };

  if (!ELIGIBLE_STATUS.has(lab.status) || lab.assay.state !== 'provided')
    return { kind: 'held', revision, holdCode: 'unsupported-source', detail: [!ELIGIBLE_STATUS.has(lab.status) ? `status:${lab.status}` : 'assay:not-provided'] };

  const geneInputs: GeneInput[] = [];
  const labPhenotypes: LabPhenotypeSource[] = [];
  const unsupported: string[] = [];
  const uncertain: string[] = [];
  for (const { finding: f, review } of decisions) {
    const map = knowledge?.gene(f.gene);
    const methodType = methodTypeOf(map);
    if (review!.decision === 'rejected') uncertain.push(`${f.id}:rejected`);
    else if (f.coverage !== 'tested' || f.analyticalState !== 'resolved' || f.interpretationState !== 'interpretable')
      uncertain.push(`${f.id}:${f.analyticalState}/${f.interpretationState}`);
    else if (map !== undefined && map.alleles === undefined && map.method === undefined) {
      // K2-D2: a phenotype-only map cannot read a diplotype, so the laboratory's phenotype is the input, exactly as the map names it, or nothing.
      const interpretation = f.laboratoryInterpretation;
      const phenotype = interpretation?.phenotype ?? null;
      if (interpretation === null || phenotype === null || !map.phenotypes.includes(phenotype)) unsupported.push(`${f.id}:phenotype-not-in-map`);
      else {
        geneInputs.push({ gene: f.gene, state: 'canonical', phenotype, callSource: 'lab-report' });
        labPhenotypes.push({ findingId: f.id, gene: f.gene, translationVersion: interpretation.translationVersion });
      }
    } else if (f.reportedCall?.kind === 'allele') {
      if (methodType === 'allele-carrier' && f.reportedCall.carrierState !== undefined && alleleNameSchema.safeParse(f.reportedCall.value).success) {
        geneInputs.push({
          gene: f.gene,
          state: 'carrier',
          allele: f.reportedCall.value,
          carrierState: f.reportedCall.carrierState,
          callSource: 'lab-report',
        });
      } else {
        unsupported.push(`${f.id}:allele`);
      }
    } else if (f.reportedCall?.kind === 'activity') {
      if (methodType === 'quantitative-activity' && hasAtMostTwoDecimals(f.reportedCall.value) && f.reportedCall.unit.length <= 40) {
        geneInputs.push({
          gene: f.gene,
          state: 'activity',
          value: f.reportedCall.value,
          unit: f.reportedCall.unit,
          callSource: 'lab-report',
        });
      } else {
        unsupported.push(`${f.id}:activity`);
      }
    } else if (f.reportedCall?.kind !== 'diplotype') unsupported.push(`${f.id}:${f.reportedCall?.kind ?? 'none'}`);
    else if (f.reportedCall.copyNumber !== null && f.reportedCall.copyNumber !== 2) {
      if (supportsCopyNumberDiplotype(f.reportedCall.value, f.reportedCall.copyNumber, map?.copyNumberSupport)) {
        geneInputs.push({ gene: f.gene, state: 'diplotype', diplotype: f.reportedCall.value });
      } else {
        unsupported.push(`${f.id}:copy-number`);
      }
    } else geneInputs.push({ gene: f.gene, state: 'diplotype', diplotype: f.reportedCall.value });
  }
  if (unsupported.length > 0) return { kind: 'held', revision, holdCode: 'unsupported-source', detail: unsupported };
  if (uncertain.length > 0) return { kind: 'held', revision, holdCode: 'unresolved-finding', detail: uncertain };
  // Include only effective choices for this series, including any that reconciled its predecessors.
  const sourceResolutionIds = conflicts.flatMap((c) => (c.resolution ? [c.resolution.id] : [])).sort();
  return { kind: 'ready', revision, geneInputs, sourceResolutionIds, reviewIds: decisions.map((d) => d.review!.id).sort(), labPhenotypes };
}
