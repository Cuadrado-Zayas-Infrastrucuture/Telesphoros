import { createHash } from 'node:crypto';
import { z } from 'zod';

const SHA256_HEX = /^[a-f0-9]{64}$/;
const NON_CLINICAL_DISCLOSURE = 'Synthetic / Not approved for clinical use. Independent clinical review required.';

export const REINTERPRETATION_CHANGE_TYPES = [
  'ACTION_ESCALATION',
  'ACTION_DEESCALATION',
  'NEW_HOLD',
  'HOLD_RESOLVED_STILL_REQUIRES_REVIEW',
  'GUIDELINE_WORDING_CHANGED',
  'UNCHANGED',
] as const;
export const reinterpretationChangeTypeSchema = z.enum(REINTERPRETATION_CHANGE_TYPES);
export type ReinterpretationChangeType = z.infer<typeof reinterpretationChangeTypeSchema>;

export const reinterpretationProvenanceStampSchema = z.strictObject({
  cpicVersion: z.string().min(1).max(32),
  dpwgVersion: z.string().min(1).max(32).optional(),
  fdaTableVersion: z.string().min(1).max(32).optional(),
  ontologyHash: z.string().regex(SHA256_HEX),
  manifestHash: z.string().regex(SHA256_HEX),
  modifierSetHash: z.string().regex(SHA256_HEX).optional(),
  priorRecordId: z.string().uuid(),
  reinterpretedAt: z.iso.datetime({ offset: true }),
  materialChangeType: reinterpretationChangeTypeSchema,
});
export type ReinterpretationProvenanceStamp = z.infer<typeof reinterpretationProvenanceStampSchema>;

export interface ReinterpretationSnapshot {
  readonly outcome: 'shown' | 'held' | 'abstained' | 'no-published-recommendation' | 'no-guideline';
  readonly strength: 'Strong' | 'Moderate' | 'Optional' | 'No recommendation' | null;
  readonly canonicalActionCode: string | null;
  readonly cellSha256: string | null;
}

export interface ReinterpretationDiffClassification {
  readonly materiallyChanged: boolean;
  readonly materialChangeType: ReinterpretationChangeType;
  readonly alertSeverity: 'high' | 'moderate' | 'none';
}

const STRENGTH_RANK: Readonly<Record<string, number>> = {
  'No recommendation': 0,
  Optional: 1,
  Moderate: 2,
  Strong: 3,
};

function strengthRank(strength: ReinterpretationSnapshot['strength']): number {
  return strength ? (STRENGTH_RANK[strength] ?? 0) : 0;
}

/**
 * Pure, deterministic classifier comparing a historical PGx result snapshot
 * against a re-evaluated snapshot under a new signed ontology/manifest release.
 * Never auto-lifts a hold: a cleared hold still emits a review alert.
 */
export function classifyReinterpretationDiff(before: ReinterpretationSnapshot, after: ReinterpretationSnapshot): ReinterpretationDiffClassification {
  if (
    before.outcome === after.outcome &&
    before.strength === after.strength &&
    before.canonicalActionCode === after.canonicalActionCode &&
    before.cellSha256 === after.cellSha256
  ) {
    return { materiallyChanged: false, materialChangeType: 'UNCHANGED', alertSeverity: 'none' };
  }

  if (before.outcome !== 'held' && after.outcome === 'held') {
    return { materiallyChanged: true, materialChangeType: 'NEW_HOLD', alertSeverity: 'high' };
  }

  if (before.outcome === 'held' && after.outcome !== 'held') {
    return {
      materiallyChanged: true,
      materialChangeType: 'HOLD_RESOLVED_STILL_REQUIRES_REVIEW',
      alertSeverity: 'moderate',
    };
  }

  const beforeRank = before.outcome === 'shown' ? strengthRank(before.strength) : -1;
  const afterRank = after.outcome === 'shown' ? strengthRank(after.strength) : -1;

  if (afterRank > beforeRank) {
    return { materiallyChanged: true, materialChangeType: 'ACTION_ESCALATION', alertSeverity: 'high' };
  }

  if (afterRank < beforeRank) {
    return { materiallyChanged: true, materialChangeType: 'ACTION_DEESCALATION', alertSeverity: 'moderate' };
  }

  if (before.canonicalActionCode !== after.canonicalActionCode) {
    return { materiallyChanged: true, materialChangeType: 'ACTION_ESCALATION', alertSeverity: 'high' };
  }

  return { materiallyChanged: true, materialChangeType: 'GUIDELINE_WORDING_CHANGED', alertSeverity: 'moderate' };
}

export interface ReinterpretationAlertInput {
  readonly patientRef: string;
  readonly drug: string;
  readonly genes: readonly string[];
  readonly implicatedMedicationRefs?: readonly string[];
  readonly provenance: ReinterpretationProvenanceStamp;
  readonly classification: ReinterpretationDiffClassification;
}

export interface FhirDetectedIssueAlert {
  readonly resourceType: 'DetectedIssue';
  readonly id: string;
  readonly status: 'preliminary';
  readonly code: {
    readonly coding: readonly [{ readonly system: string; readonly code: 'PGX-REINTERP'; readonly display: string }];
  };
  readonly severity: 'high' | 'moderate';
  readonly patient: { readonly reference: string };
  readonly identifiedDateTime: string;
  readonly implicated?: readonly { readonly reference: string }[];
  readonly detail: string;
}

function deterministicAlertId(seed: string): string {
  return `pgx-reinterp-${createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;
}

/**
 * Builds an audit-stamped FHIR R4 `DetectedIssue` carrying the cryptographic
 * `CPIC_Version + Ontology_Hash + Manifest_Hash` provenance tuple.
 * Returns `null` when `classification.materiallyChanged` is false (zero alert noise).
 */
export function buildReinterpretationDetectedIssue(input: ReinterpretationAlertInput): FhirDetectedIssueAlert | null {
  if (!input.classification.materiallyChanged || input.classification.alertSeverity === 'none') {
    return null;
  }

  const prov = reinterpretationProvenanceStampSchema.parse(input.provenance);
  const modifierPart = prov.modifierSetHash ? ` | ModifierSet:${prov.modifierSetHash.slice(0, 12)}` : '';
  const provenanceLine = `Provenance: CPIC:${prov.cpicVersion} | Ontology:${prov.ontologyHash.slice(0, 12)} | Manifest:${prov.manifestHash.slice(0, 12)}${modifierPart} | Prior:${prov.priorRecordId}.`;

  return {
    resourceType: 'DetectedIssue',
    id: deterministicAlertId(`${prov.priorRecordId}:${prov.ontologyHash}:${prov.manifestHash}:${input.drug}`),
    status: 'preliminary',
    code: {
      coding: [
        {
          system: 'https://telesphoros.app/CodeSystem/pgx-alerts',
          code: 'PGX-REINTERP',
          display: 'Pharmacogenomic Retroactive Re-Interpretation Alert',
        },
      ],
    },
    severity: input.classification.alertSeverity,
    patient: { reference: input.patientRef },
    identifiedDateTime: prov.reinterpretedAt,
    ...(input.implicatedMedicationRefs && input.implicatedMedicationRefs.length > 0 ? { implicated: input.implicatedMedicationRefs.map((reference) => ({ reference })) } : {}),
    detail: [
      `PGx guideline/manifest update (${input.classification.materialChangeType}) for ${input.drug} (${input.genes.join(', ')}).`,
      provenanceLine,
      NON_CLINICAL_DISCLOSURE,
    ].join(' '),
  };
}
