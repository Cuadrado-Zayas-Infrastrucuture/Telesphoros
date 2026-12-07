import { describe, expect, it } from 'vitest';
import { PRODUCTION_JOBS, pgxRetroactiveReinterpret } from './definitions';
import {
  buildReinterpretationDetectedIssue,
  classifyReinterpretationDiff,
  reinterpretationProvenanceStampSchema,
  type ReinterpretationProvenanceStamp,
  type ReinterpretationSnapshot,
} from './reinterpretation';

const ONTOLOGY_HASH = '4a8f9b2c1d7e6f5a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a';
const MANIFEST_HASH = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
const MODIFIER_HASH = '1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c';
const PRIOR_UUID = '11111111-2222-4333-8444-555555555555';

const BASE_PROVENANCE: ReinterpretationProvenanceStamp = {
  cpicVersion: '2026.1',
  dpwgVersion: '2025.4',
  ontologyHash: ONTOLOGY_HASH,
  manifestHash: MANIFEST_HASH,
  modifierSetHash: MODIFIER_HASH,
  priorRecordId: PRIOR_UUID,
  reinterpretedAt: '2026-12-07T16:00:00Z',
  materialChangeType: 'ACTION_ESCALATION',
};

describe('pgxRetroactiveReinterpret job definition', () => {
  it('stays dormant outside PRODUCTION_JOBS and validates strict SHA-256 payload', () => {
    expect(PRODUCTION_JOBS.some((j) => j.type === 'pgx.retroactive-reinterpret')).toBe(false);
    expect(pgxRetroactiveReinterpret.type).toBe('pgx.retroactive-reinterpret');

    const parsed = pgxRetroactiveReinterpret.payload.parse({
      targetKnowledgeSetId: ONTOLOGY_HASH,
      targetCpicVersion: '2026.1',
      targetManifestSha256: MANIFEST_HASH,
    });
    expect(parsed.dryRun).toBe(true);

    expect(() =>
      pgxRetroactiveReinterpret.payload.parse({
        targetKnowledgeSetId: 'not-a-sha256',
        targetCpicVersion: '2026.1',
      }),
    ).toThrow();
  });
});

describe('classifyReinterpretationDiff', () => {
  const shownModerate: ReinterpretationSnapshot = {
    outcome: 'shown',
    strength: 'Moderate',
    canonicalActionCode: 'USE_LABEL_DOSING_MONITOR',
    cellSha256: 'a'.repeat(64),
  };

  it('returns UNCHANGED with zero alert severity when snapshots are identical', () => {
    expect(classifyReinterpretationDiff(shownModerate, { ...shownModerate })).toEqual({
      materiallyChanged: false,
      materialChangeType: 'UNCHANGED',
      alertSeverity: 'none',
    });
  });

  it('classifies strength upgrade as ACTION_ESCALATION (high)', () => {
    const shownStrong: ReinterpretationSnapshot = {
      outcome: 'shown',
      strength: 'Strong',
      canonicalActionCode: 'AVOID_USE_ALTERNATIVE',
      cellSha256: 'b'.repeat(64),
    };
    expect(classifyReinterpretationDiff(shownModerate, shownStrong)).toEqual({
      materiallyChanged: true,
      materialChangeType: 'ACTION_ESCALATION',
      alertSeverity: 'high',
    });
  });

  it('classifies transition into held as NEW_HOLD (high)', () => {
    const held: ReinterpretationSnapshot = {
      outcome: 'held',
      strength: null,
      canonicalActionCode: null,
      cellSha256: null,
    };
    expect(classifyReinterpretationDiff(shownModerate, held)).toEqual({
      materiallyChanged: true,
      materialChangeType: 'NEW_HOLD',
      alertSeverity: 'high',
    });
  });

  it('classifies cleared hold as HOLD_RESOLVED_STILL_REQUIRES_REVIEW (moderate, never silent auto-lift)', () => {
    const held: ReinterpretationSnapshot = {
      outcome: 'held',
      strength: null,
      canonicalActionCode: null,
      cellSha256: null,
    };
    expect(classifyReinterpretationDiff(held, shownModerate)).toEqual({
      materiallyChanged: true,
      materialChangeType: 'HOLD_RESOLVED_STILL_REQUIRES_REVIEW',
      alertSeverity: 'moderate',
    });
  });

  it('classifies wording-only cell hash change as GUIDELINE_WORDING_CHANGED (moderate)', () => {
    const wordingChanged: ReinterpretationSnapshot = {
      ...shownModerate,
      cellSha256: 'c'.repeat(64),
    };
    expect(classifyReinterpretationDiff(shownModerate, wordingChanged)).toEqual({
      materiallyChanged: true,
      materialChangeType: 'GUIDELINE_WORDING_CHANGED',
      alertSeverity: 'moderate',
    });
  });
});

describe('buildReinterpretationDetectedIssue', () => {
  it('returns null when classification is UNCHANGED (zero alert noise)', () => {
    const alert = buildReinterpretationDetectedIssue({
      patientRef: 'Patient/SYN-PAT-001',
      drug: 'clopidogrel',
      genes: ['CYP2C19'],
      provenance: { ...BASE_PROVENANCE, materialChangeType: 'UNCHANGED' },
      classification: { materiallyChanged: false, materialChangeType: 'UNCHANGED', alertSeverity: 'none' },
    });
    expect(alert).toBeNull();
  });

  it('emits an audit-stamped FHIR R4 DetectedIssue with CPIC_Version + Ontology_Hash + Manifest_Hash provenance', () => {
    expect(reinterpretationProvenanceStampSchema.parse(BASE_PROVENANCE).cpicVersion).toBe('2026.1');

    const alert = buildReinterpretationDetectedIssue({
      patientRef: 'Patient/SYN-PAT-001',
      drug: 'clopidogrel',
      genes: ['CYP2C19'],
      implicatedMedicationRefs: ['MedicationRequest/SYN-MED-CLOP-1'],
      provenance: BASE_PROVENANCE,
      classification: { materiallyChanged: true, materialChangeType: 'ACTION_ESCALATION', alertSeverity: 'high' },
    });

    expect(alert).not.toBeNull();
    expect(alert?.resourceType).toBe('DetectedIssue');
    expect(alert?.status).toBe('preliminary');
    expect(alert?.severity).toBe('high');
    expect(alert?.code.coding[0].code).toBe('PGX-REINTERP');
    expect(alert?.implicated).toEqual([{ reference: 'MedicationRequest/SYN-MED-CLOP-1' }]);
    expect(alert?.detail).toContain('CPIC:2026.1');
    expect(alert?.detail).toContain(`Ontology:${ONTOLOGY_HASH.slice(0, 12)}`);
    expect(alert?.detail).toContain(`Manifest:${MANIFEST_HASH.slice(0, 12)}`);
    expect(alert?.detail).toContain(`ModifierSet:${MODIFIER_HASH.slice(0, 12)}`);
    expect(alert?.detail).toContain('Synthetic / Not approved for clinical use.');
  });
});
