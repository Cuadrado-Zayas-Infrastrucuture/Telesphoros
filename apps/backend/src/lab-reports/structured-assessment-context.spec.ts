import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type EvaluationContext as CpicEvaluationContext } from '@telesphoros/cpic-schema';
import { evaluationDtoSchema, parseSyntheticPgxPackage, structuredAssessmentRequestSchema, type StructuredPreview } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { Env } from '../config/env';
import { loadKnowledge } from '../services/knowledge/knowledge-loader';
import type { KnowledgeSet } from '../services/knowledge/knowledge-set';
import type { EvaluationInput, Projected } from '../storage/ledger-records';
import { evaluationIdentityKey } from '../storage/postgres/ledger-records.repository';
import type { StoredStructuredRevision, StructuredSnapshot } from '../storage/structured-revisions.repository';
import { EvaluationsService, STRUCTURED_ASSESSMENT_SCOPE } from './evaluations.service';
import { toEvaluationDto } from './lab-report.mapper';

const REPO = resolve(__dirname, '../../../..');

type SyntheticPgxLabReport = StructuredPreview['laboratoryReport'];
const baseReport: SyntheticPgxLabReport = parseSyntheticPgxPackage(readFileSync(resolve(REPO, 'data/fixtures/pgx-contracts/resolved/package.json'), 'utf8')).report;
const baseFinding = baseReport.findings[0]!;

const TENANT_ID = '00000000-0000-4000-8000-000000000010';
const PATIENT_ID = '00000000-0000-4000-8000-000000000020';
const REPORT_ID = '00000000-0000-4000-8000-000000000030';
const REVISION_ID = '00000000-0000-4000-8000-000000000040';
const LINK_DECISION_ID = '00000000-0000-4000-8000-000000000050';
const REVIEW_ID_A = '00000000-0000-4000-8000-000000000060';
const REVIEW_ID_B = '00000000-0000-4000-8000-000000000061';
const REVIEW_ID_C = '00000000-0000-4000-8000-000000000062';
const REVIEW_ID_D = '00000000-0000-4000-8000-000000000063';
const SHA = 'a'.repeat(64);
const OBJ_VER = 'v1';

const PROVENANCE = {
  source: 'SYNTHETIC SCHEMA 1.4 ASSESSMENT TEST FIXTURE',
  sourceUrl: 'https://example.invalid/synthetic-s1-test',
  retrievedAt: '2026-12-06',
  sourceVersion: 'syn-1.4-test',
  license: 'proprietary',
  redistribution: 'restricted',
};

function createSchema14KnowledgeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'telesphoros-s1-ctx-'));
  mkdirSync(join(dir, 'phenotypes'), { recursive: true });
  mkdirSync(join(dir, 'guidelines'), { recursive: true });

  const write = (rel: string, value: unknown) => writeFileSync(join(dir, rel), JSON.stringify(value, null, 2));

  // GENEA: function-pair for context-scoped drugx (PCI vs Stroke)
  write('phenotypes/gene-genea-1-4.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'gene-genea-1-4',
    kind: 'gene-phenotype-map',
    gene: 'GENEA',
    hgncId: 'syn-hgnc-genea',
    origin: 'unknown',
    pharmvarVersion: 'syn-pharmvar-1',
    phenotypes: ['Normal Metabolizer', 'Intermediate Metabolizer', 'Poor Metabolizer'],
    alleles: [
      { name: '*1', function: 'Normal function' },
      { name: '*2', function: 'No function' },
    ],
    method: {
      type: 'function-pair',
      rows: [
        { functions: ['Normal function', 'Normal function'], phenotype: 'Normal Metabolizer' },
        { functions: ['Normal function', 'No function'], phenotype: 'Intermediate Metabolizer' },
        { functions: ['No function', 'No function'], phenotype: 'Poor Metabolizer' },
      ],
    },
  });

  // GENEB: activity-score with linear copyNumberSupport
  write('phenotypes/gene-geneb-1-4.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'gene-geneb-1-4',
    kind: 'gene-phenotype-map',
    gene: 'GENEB',
    hgncId: 'syn-hgnc-geneb',
    origin: 'unknown',
    pharmvarVersion: 'syn-pharmvar-1',
    phenotypes: ['Poor Metabolizer', 'Normal Metabolizer'],
    alleles: [
      { name: '*1', function: 'Normal function', activityValue: 1 },
      { name: '*4', function: 'No function', activityValue: 0 },
    ],
    copyNumberSupport: { maxCopies: 4, multiplierMethod: 'linear' },
    method: {
      type: 'activity-score',
      ranges: [
        { min: 0, max: 0, minInclusive: true, maxInclusive: true, phenotype: 'Poor Metabolizer' },
        { min: 1, max: 2.25, minInclusive: true, maxInclusive: true, phenotype: 'Normal Metabolizer' },
      ],
    },
  });

  // GENEC: allele-carrier
  write('phenotypes/gene-genec-1-4.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'gene-genec-1-4',
    kind: 'gene-phenotype-map',
    gene: 'GENEC',
    hgncId: 'syn-hgnc-genec',
    origin: 'unknown',
    pharmvarVersion: 'syn-pharmvar-1',
    phenotypes: ['Carrier Positive', 'Carrier Negative'],
    alleles: [{ name: '*57:01', function: 'Risk allele' }],
    method: {
      type: 'allele-carrier',
      rows: [
        { allele: '*57:01', carrierState: 'positive', phenotype: 'Carrier Positive' },
        { allele: '*57:01', carrierState: 'negative', phenotype: 'Carrier Negative' },
      ],
    },
  });

  // GENED: quantitative-activity
  write('phenotypes/gene-gened-1-4.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'gene-gened-1-4',
    kind: 'gene-phenotype-map',
    gene: 'GENED',
    hgncId: 'syn-hgnc-gened',
    origin: 'unknown',
    phenotypes: ['Deficient', 'Normal'],
    method: {
      type: 'quantitative-activity',
      unit: 'U/g Hb',
      ranges: [
        { min: 0, max: 4.9, minInclusive: true, maxInclusive: true, phenotype: 'Deficient' },
        { min: 5, max: 25, minInclusive: true, maxInclusive: true, phenotype: 'Normal' },
      ],
    },
  });

  // Two context-scoped guidelines for drugx on GENEA (PCI vs Stroke)
  write('guidelines/drugx-genea-pci.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'drugx-genea-pci',
    kind: 'guideline',
    guidelineVersion: 'syn-1.4-test',
    title: 'Synthetic GENEA guideline for drugx (PCI)',
    drug: 'drugx',
    rxcui: 'syn-rxcui-drugx',
    cpicLevel: 'A',
    context: {
      indication: { system: 'snomed', code: '415070008', label: 'Percutaneous coronary intervention' },
      population: 'adult',
      route: ['oral'],
    },
    genes: ['GENEA'],
    supersedes: [],
    recommendations: [
      {
        when: { GENEA: 'Intermediate Metabolizer' },
        locator: { table: 'Table PCI-1', row: 'IM' },
        verification: { state: 'verified', verifiedBy: 'SYN-QA', verifiedAt: '2026-12-06' },
        strength: 'Strong',
        recommendationText: 'Synthetic PCI: avoid drugx and use alternative.',
        origin: 'unknown',
      },
    ],
  });

  write('guidelines/drugx-genea-stroke.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'drugx-genea-stroke',
    kind: 'guideline',
    guidelineVersion: 'syn-1.4-test',
    title: 'Synthetic GENEA guideline for drugx (Stroke)',
    drug: 'drugx',
    rxcui: 'syn-rxcui-drugx',
    cpicLevel: 'A',
    context: {
      indication: { system: 'icd10', code: 'I63', label: 'Cerebral infarction' },
      population: 'adult',
      route: ['oral'],
    },
    genes: ['GENEA'],
    supersedes: [],
    recommendations: [
      {
        when: { GENEA: 'Intermediate Metabolizer' },
        locator: { table: 'Table Stroke-2', row: 'IM' },
        verification: { state: 'verified', verifiedBy: 'SYN-QA', verifiedAt: '2026-12-06' },
        strength: 'Moderate',
        recommendationText: 'Synthetic Stroke: consider alternative neurovascular agent.',
        origin: 'unknown',
      },
    ],
  });

  // Guidelines for CNV (GENEB), carrier (GENEC), and quantitative-activity (GENED)
  write('guidelines/drugb-geneb.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'drugb-geneb',
    kind: 'guideline',
    guidelineVersion: 'syn-1.4-test',
    title: 'Synthetic GENEB guideline for drugb',
    drug: 'drugb',
    rxcui: 'syn-rxcui-drugb',
    genes: ['GENEB'],
    supersedes: [],
    recommendations: [
      {
        when: { GENEB: 'Normal Metabolizer' },
        locator: { table: 'Table B-1', row: 'NM' },
        verification: { state: 'verified', verifiedBy: 'SYN-QA', verifiedAt: '2026-12-06' },
        strength: 'Strong',
        recommendationText: 'Synthetic drugb: standard dosing for CNV activity score 2.',
        origin: 'unknown',
      },
    ],
  });

  write('guidelines/drugc-genec.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'drugc-genec',
    kind: 'guideline',
    guidelineVersion: 'syn-1.4-test',
    title: 'Synthetic GENEC guideline for drugc',
    drug: 'drugc',
    rxcui: 'syn-rxcui-drugc',
    genes: ['GENEC'],
    supersedes: [],
    recommendations: [
      {
        when: { GENEC: 'Carrier Positive' },
        locator: { table: 'Table C-1', row: 'Positive' },
        verification: { state: 'verified', verifiedBy: 'SYN-QA', verifiedAt: '2026-12-06' },
        strength: 'Strong',
        recommendationText: 'Synthetic drugc: contraindicated for carrier positive.',
        origin: 'unknown',
      },
    ],
  });

  write('guidelines/drugd-gened.json', {
    schemaVersion: '1.4',
    synthetic: true,
    provenance: PROVENANCE,
    review: { status: 'unreviewed' },
    id: 'drugd-gened',
    kind: 'guideline',
    guidelineVersion: 'syn-1.4-test',
    title: 'Synthetic GENED guideline for drugd',
    drug: 'drugd',
    rxcui: 'syn-rxcui-drugd',
    genes: ['GENED'],
    supersedes: [],
    recommendations: [
      {
        when: { GENED: 'Deficient' },
        locator: { table: 'Table D-1', row: 'Deficient' },
        verification: { state: 'verified', verifiedBy: 'SYN-QA', verifiedAt: '2026-12-06' },
        strength: 'Strong',
        recommendationText: 'Synthetic drugd: avoid in enzyme deficiency.',
        origin: 'unknown',
      },
    ],
  });

  return dir;
}

function makeFinding(over: Record<string, unknown>): SyntheticPgxLabReport['findings'][number] {
  return { ...baseFinding, ...over } as SyntheticPgxLabReport['findings'][number];
}

function buildSnapshot(findings: SyntheticPgxLabReport['findings'], reviewIds: string[]): StructuredSnapshot {
  if (baseReport.assay.state !== 'provided') throw new Error('Expected base S1 fixture to provide an assay manifest.');
  const targets = findings.map((f) => ({
    id: f.targetId,
    gene: f.gene,
    variantClasses: ['sequence', 'copy-number', 'activity'] as const,
    alleles: ['*1', '*2'],
    limitations: ['Synthetic test target.'],
  }));
  const laboratoryReport = {
    ...baseReport,
    assay: { state: 'provided', manifest: { ...baseReport.assay.manifest, targets } },
    findings,
  } as unknown as SyntheticPgxLabReport;

  const revision: StoredStructuredRevision = {
    id: REVISION_ID,
    reportId: REPORT_ID,
    patientId: PATIENT_ID,
    sha256: SHA,
    objectVersion: OBJ_VER,
    patientLinkDecisionId: LINK_DECISION_ID,
    createdAt: '2026-12-06T00:00:00.000Z',
    laboratoryReport,
    currentBinding: true,
  };
  return {
    revisions: [revision],
    reviews: findings.map((f, idx) => ({
      id: reviewIds[idx]!,
      revisionId: REVISION_ID,
      findingId: f.id,
      decision: 'accepted-as-evidence',
      reasonCode: 'matches-source',
      createdAt: '2026-12-06T00:01:00.000Z',
    })),
    resolutions: [],
  };
}

describe('EvaluationsService.assessStructured with Schema 1.4 clinical context', () => {
  let knowledgeDir: string;
  let knowledge: KnowledgeSet;

  beforeAll(async () => {
    knowledgeDir = createSchema14KnowledgeDir();
    knowledge = await loadKnowledge({ directory: knowledgeDir, mode: 'non-production' });
  });

  afterAll(() => {
    if (knowledgeDir) rmSync(knowledgeDir, { recursive: true, force: true });
  });

  function createHarness(snapshot: StructuredSnapshot) {
    const storedByIdentity = new Map<string, { record: Projected; input: EvaluationInput }>();
    let nextOrdinal = 1;

    const reports = {
      findById: jest.fn().mockResolvedValue({
        id: REPORT_ID,
        tenantId: TENANT_ID,
        patientId: PATIENT_ID,
        type: 'structured',
        sha256: SHA,
        objectVersion: OBJ_VER,
      }),
    };
    const structured = {
      readForReport: jest.fn().mockResolvedValue(snapshot),
    };
    const ledger = {
      latestPatientDecision: jest.fn().mockResolvedValue({
        id: LINK_DECISION_ID,
        decision: 'verified',
        patientId: PATIENT_ID,
        reportSha256: SHA,
        objectVersion: OBJ_VER,
      }),
      listDisputes: jest.fn().mockResolvedValue([]),
      insertEvaluation: jest.fn(async (_tenantId: string, _actor: string, input: EvaluationInput) => {
        const key = evaluationIdentityKey(input);
        const existing = storedByIdentity.get(key);
        if (existing) return { record: existing.record, created: false };
        const id = `00000000-0000-4000-8000-${String(1000 + nextOrdinal++).padStart(12, '0')}`;
        const record: Projected = {
          id,
          tenantId: TENANT_ID,
          seq: String(nextOrdinal),
          createdBy: 'syn-clinician',
          reportId: input.reportId,
          patientId: input.patientId,
          captureId: input.captureId,
          structuredRevisionId: input.structuredRevisionId,
          disposition: input.disposition,
          holdCode: input.holdCode,
          knowledgeSetId: input.knowledgeSetId,
          engineVersion: input.engineVersion,
          binding: input.binding,
          geneInputs: input.geneInputs,
          results: input.results.map((r, ordinal) => ({
            id: `00000000-0000-4000-8000-${String(2000 + nextOrdinal * 100 + ordinal).padStart(12, '0')}`,
            ordinal,
            drug: r.drug,
            genes: r.genes,
            outcome: r.outcome,
            reasonCode: 'reasonCode' in r ? r.reasonCode : null,
            strength: 'strength' in r ? r.strength : null,
            citation: 'citation' in r ? r.citation : null,
            recommendationText: 'recommendationText' in r ? r.recommendationText : null,
            implication: 'implication' in r ? r.implication : null,
            geneEvidence: r.geneStates,
          })),
          geneStates: input.geneStates.map((s) => ({
            gene: s.gene,
            state: s.state,
            phenotype: s.phenotype,
            diplotype: s.diplotype,
            activityScore: s.activityScore === null ? null : String(s.activityScore),
            reasonCode: s.reasonCode,
          })),
          createdAt: '2026-12-06T00:02:00.000Z',
        };
        storedByIdentity.set(key, { record, input });
        return { record, created: true };
      }),
      viewOfEvaluation: jest.fn(async () => ({
        context: { acceptance: null, corrections: [] },
        current: true,
        activeDisputes: 0,
        patientLink: 'verified' as const,
      })),
      evaluationView: jest.fn(async (_tenantId: string, id: string) => {
        for (const entry of storedByIdentity.values()) {
          if (entry.record.id === id) {
            return {
              record: entry.record,
              context: { acceptance: null, corrections: [] },
              current: true,
              activeDisputes: 0,
              patientLink: 'verified' as const,
            };
          }
        }
        return undefined;
      }),
    };

    const env = {
      NODE_ENV: 'test',
      SYNTHETIC_ASSESSMENT: 'enabled',
      BUILD_VERSION: 'test-build-s1',
    } as Env;

    const service = new EvaluationsService(
      reports as never,
      {} as never,
      {} as never,
      env,
      ledger as never,
      undefined,
      undefined,
      undefined,
      undefined,
      structured as never,
      knowledge,
    );

    const principal: Principal = { sub: 'syn-clinician', tenantId: TENANT_ID, roles: ['clinician'] };
    return { service, principal, storedByIdentity };
  }

  it('disambiguates Schema 1.4 context-scoped drugx guidelines (PCI vs Stroke) and creates distinct idempotent evaluations', async () => {
    const snapshot = buildSnapshot(
      [
        makeFinding({
          id: 'syn-f-genea',
          targetId: 'syn-t-genea',
          gene: 'GENEA',
          reportedCall: { kind: 'diplotype', originalText: 'GENEA *1/*2', value: '*1/*2', phase: 'resolved', copyNumber: 2 },
          laboratoryInterpretation: null,
        }),
      ],
      [REVIEW_ID_A],
    );
    const { service, principal, storedByIdentity } = createHarness(snapshot);

    const pciContext: CpicEvaluationContext = { indicationCode: '415070008', population: 'adult', route: 'oral' };
    const strokeContext: CpicEvaluationContext = { indicationCode: 'I63', population: 'adult', route: 'oral' };

    // 1. PCI context -> exact PCI wording
    const pciFirst = await service.assessStructured(principal, REPORT_ID, pciContext);
    expect(pciFirst.created).toBe(true);
    const pciDto = evaluationDtoSchema.parse(pciFirst.evaluation);
    expect(pciDto.scope).toBe(STRUCTURED_ASSESSMENT_SCOPE);
    expect(pciDto.evaluationContext).toEqual(pciContext);
    expect(pciDto.results.find((r) => r.drug === 'drugx')).toMatchObject({
      outcome: 'shown',
      strength: 'Strong',
      recommendationText: 'Synthetic PCI: avoid drugx and use alternative.',
    });

    // 2. Repeating the exact same PCI context is idempotent (created: false, same id)
    const pciRepeat = await service.assessStructured(principal, REPORT_ID, pciContext);
    expect(pciRepeat.created).toBe(false);
    expect(pciRepeat.evaluation.id).toBe(pciDto.id);

    // 3. Stroke context -> distinct evaluation id and exact Stroke wording
    const strokeFirst = await service.assessStructured(principal, REPORT_ID, strokeContext);
    expect(strokeFirst.created).toBe(true);
    expect(strokeFirst.evaluation.id).not.toBe(pciDto.id);
    const strokeDto = evaluationDtoSchema.parse(strokeFirst.evaluation);
    expect(strokeDto.evaluationContext).toEqual(strokeContext);
    expect(strokeDto.results.find((r) => r.drug === 'drugx')).toMatchObject({
      outcome: 'shown',
      strength: 'Moderate',
      recommendationText: 'Synthetic Stroke: consider alternative neurovascular agent.',
    });

    // 4. Omitting context fails closed on drugx (held / clinical-context-required) and omits evaluationContext
    const noContext = await service.assessStructured(principal, REPORT_ID);
    expect(noContext.created).toBe(true);
    expect(noContext.evaluation.id).not.toBe(pciDto.id);
    expect(noContext.evaluation.id).not.toBe(strokeDto.id);
    const noContextDto = evaluationDtoSchema.parse(noContext.evaluation);
    expect(noContextDto.evaluationContext).toBeUndefined();
    expect(noContextDto.results.find((r) => r.drug === 'drugx')).toMatchObject({
      outcome: 'held',
      reasonCode: 'clinical-context-required',
      recommendationText: null,
    });

    // 5. knowledgeDiff automatically reuses the stored binding.evaluationContext from PCI evaluation
    const diff = await service.knowledgeDiff(principal, pciDto.id);
    expect(diff.drugDiffs.find((d) => d.drug === 'drugx')).toMatchObject({
      change: 'unchanged',
      after: {
        outcome: 'shown',
        strength: 'Strong',
        recommendationText: 'Synthetic PCI: avoid drugx and use alternative.',
      },
    });

    expect(storedByIdentity.size).toBe(3);
  });

  it('evaluates Schema 1.4 CNV, allele-carrier, and quantitative-activity findings end-to-end', async () => {
    const snapshot = buildSnapshot(
      [
        makeFinding({
          id: 'syn-f-geneb',
          targetId: 'syn-t-geneb',
          gene: 'GENEB',
          reportedCall: { kind: 'diplotype', originalText: 'GENEB *1x2/*4', value: '*1x2/*4', phase: 'resolved', copyNumber: 3 },
          laboratoryInterpretation: null,
        }),
        makeFinding({
          id: 'syn-f-genec',
          targetId: 'syn-t-genec',
          gene: 'GENEC',
          reportedCall: { kind: 'allele', originalText: 'GENEC*57:01 positive', value: '*57:01', nomenclatureVersion: 'syn-1', carrierState: 'positive' },
          laboratoryInterpretation: null,
        }),
        makeFinding({
          id: 'syn-f-gened',
          targetId: 'syn-t-gened',
          gene: 'GENED',
          reportedCall: { kind: 'activity', originalText: '2.5 U/g Hb', value: 2.5, unit: 'U/g Hb', method: 'spectrophotometry', measuredAt: baseReport.specimen.collectedAt },
          laboratoryInterpretation: null,
        }),
      ],
      [REVIEW_ID_B, REVIEW_ID_C, REVIEW_ID_D],
    );
    const { service, principal } = createHarness(snapshot);
    const out = await service.assessStructured(principal, REPORT_ID);
    const dto = evaluationDtoSchema.parse(out.evaluation);

    expect(dto.geneStates.find((g) => g.gene === 'GENEB')).toMatchObject({ state: 'canonical', phenotype: 'Normal Metabolizer', activityScore: '2' });
    expect(dto.geneStates.find((g) => g.gene === 'GENEC')).toMatchObject({ state: 'canonical', phenotype: 'Carrier Positive' });
    expect(dto.geneStates.find((g) => g.gene === 'GENED')).toMatchObject({ state: 'canonical', phenotype: 'Deficient' });

    expect(dto.results.find((r) => r.drug === 'drugb')).toMatchObject({
      outcome: 'shown',
      strength: 'Strong',
      recommendationText: 'Synthetic drugb: standard dosing for CNV activity score 2.',
    });
    expect(dto.results.find((r) => r.drug === 'drugc')).toMatchObject({
      outcome: 'shown',
      strength: 'Strong',
      recommendationText: 'Synthetic drugc: contraindicated for carrier positive.',
    });
    expect(dto.results.find((r) => r.drug === 'drugd')).toMatchObject({ outcome: 'shown', strength: 'Strong', recommendationText: 'Synthetic drugd: avoid in enzyme deficiency.' });
  });

  it('omits evaluationContext from EvaluationDto when binding has no evaluationContext', () => {
    const dto = toEvaluationDto(
      {
        id: '00000000-0000-4000-8000-000000009999',
        tenantId: TENANT_ID,
        seq: '1',
        createdBy: 'syn-clinician',
        reportId: REPORT_ID,
        patientId: PATIENT_ID,
        captureId: null,
        disposition: 'evaluated',
        holdCode: null,
        knowledgeSetId: 'k'.repeat(64),
        engineVersion: 'test-build-s1',
        binding: { scope: STRUCTURED_ASSESSMENT_SCOPE },
        geneInputs: [],
        results: [],
        geneStates: [],
        createdAt: '2026-12-06T00:00:00.000Z',
      },
      { acceptance: null, corrections: [], current: true, activeDisputes: 0, patientLink: 'verified', loadedKnowledgeSetId: null },
    );
    expect(dto.evaluationContext).toBeUndefined();
  });

  it('validates POST /reports/:id/structured-assessment request body strictly and preserves bodyless callers', () => {
    const pipe = new ZodValidationPipe(structuredAssessmentRequestSchema);
    expect(pipe.transform(undefined)).toEqual({});
    expect(pipe.transform({})).toEqual({});
    expect(pipe.transform({ context: { indicationCode: '415070008', population: 'adult', route: 'oral' } })).toEqual({
      context: { indicationCode: '415070008', population: 'adult', route: 'oral' },
    });
    expect(
      pipe.transform({
        context: {
          ageYears: 12.5,
          weightKg: 40.5,
          doseIntent: 'low-initial-dose',
          dailyDose: { value: 325, unit: 'mg/day' },
          treatmentHistory: 'naive',
          therapyPhase: 'loading',
          alternativesAvailable: true,
        },
      }),
    ).toEqual({
      context: {
        ageYears: 12.5,
        weightKg: 40.5,
        doseIntent: 'low-initial-dose',
        dailyDose: { value: 325, unit: 'mg/day' },
        treatmentHistory: 'naive',
        therapyPhase: 'loading',
        alternativesAvailable: true,
      },
    });

    for (const invalid of [
      { context: {} },
      { context: { indicationCode: 'bad code!' } },
      { context: { population: 'geriatric' } },
      { context: { weightKg: 0 } },
      { context: { dailyDose: { value: 101, unit: 'g/day' } } },
      { context: { dailyDose: { value: 500, unit: 'mcg/day' } } },
      { context: { alternativesAvailable: 'true' } },
      { unknown: 'SYNTHETIC-EXTRA' },
      null,
      [],
      'raw',
    ]) {
      expect(() => pipe.transform(invalid)).toThrow('The request was not valid.');
    }
  });
});
