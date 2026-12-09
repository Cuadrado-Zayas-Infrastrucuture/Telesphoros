import { describe, expect, it } from 'vitest';
import { evaluateGetRmConcordance, getRmReferenceCaseSchema, vendorAdapterObservationSchema, type GetRmReferenceCase, type VendorAdapterObservation } from '../src/index';

const SYNTHETIC_GETRM_PANEL: readonly GetRmReferenceCase[] = [
  getRmReferenceCaseSchema.parse({
    sampleId: 'SYN-GETRM-01',
    gene: 'CYP2D6',
    consensusDiplotype: '*36+*10/*10',
    expectedCopyNumber: 3,
    structuralHybridTag: '*36+*10',
    ampTier: 'Tier 1',
  }),
  getRmReferenceCaseSchema.parse({
    sampleId: 'SYN-GETRM-02',
    gene: 'CYP2D6',
    consensusDiplotype: '*1x2/*4',
    expectedCopyNumber: 3,
    structuralHybridTag: 'duplication',
    ampTier: 'Tier 1',
  }),
  getRmReferenceCaseSchema.parse({
    sampleId: 'SYN-GETRM-03',
    gene: 'CYP2C9',
    consensusDiplotype: '*1/*8',
    expectedCopyNumber: 2,
    structuralHybridTag: 'none',
    ampTier: 'Tier 1',
  }),
  getRmReferenceCaseSchema.parse({
    sampleId: 'SYN-GETRM-04',
    gene: 'CYP2C19',
    consensusDiplotype: '*2/*17',
    expectedCopyNumber: 2,
    structuralHybridTag: 'none',
    ampTier: 'Tier 1',
  }),
];

describe('evaluateGetRmConcordance (Partner Adapter Readiness Gate)', () => {
  it('passes readiness gate for Illumina DRAGEN WGS + Cyrius with 100% exact consensus concordance', () => {
    const observations: VendorAdapterObservation[] = [
      vendorAdapterObservationSchema.parse({
        sampleId: 'SYN-GETRM-01',
        vendor: 'illumina',
        platform: 'illumina-dragen-wgs',
        gene: 'CYP2D6',
        analyticalState: 'resolved',
        calledDiplotype: '*10/*36+*10', // flipped order still matches canonically
        copyNumber: 3,
        referenceCertainty: 'confirmed-variant',
      }),
      vendorAdapterObservationSchema.parse({
        sampleId: 'SYN-GETRM-02',
        vendor: 'illumina',
        platform: 'illumina-dragen-wgs',
        gene: 'CYP2D6',
        analyticalState: 'resolved',
        calledDiplotype: '*1x2/*4',
        copyNumber: 3,
        referenceCertainty: 'confirmed-variant',
      }),
      vendorAdapterObservationSchema.parse({
        sampleId: 'SYN-GETRM-03',
        vendor: 'illumina',
        platform: 'illumina-dragen-wgs',
        gene: 'CYP2C9',
        analyticalState: 'resolved',
        calledDiplotype: '*1/*8',
        copyNumber: 2,
        referenceCertainty: 'confirmed-variant',
      }),
      vendorAdapterObservationSchema.parse({
        sampleId: 'SYN-GETRM-04',
        vendor: 'illumina',
        platform: 'illumina-dragen-wgs',
        gene: 'CYP2C19',
        analyticalState: 'resolved',
        calledDiplotype: '*2/*17',
        copyNumber: 2,
        referenceCertainty: 'confirmed-variant',
      }),
    ];

    const report = evaluateGetRmConcordance(SYNTHETIC_GETRM_PANEL, observations);
    expect(report.partnerReadinessGate).toBe('PASS');
    expect(report.exactMatchCount).toBe(4);
    expect(report.discordantCount).toBe(0);
    expect(report.falseNegativeAssumedRefCount).toBe(0);
    expect(report.structuralHybridMissCount).toBe(0);
  });

  it('passes unphased duplication candidate sets when consensus is included (Thermo Fisher 3-probe OpenArray on covered genes)', () => {
    const coveredPanel = SYNTHETIC_GETRM_PANEL.filter((c) => c.sampleId !== 'SYN-GETRM-03');
    const observations: VendorAdapterObservation[] = [
      {
        sampleId: 'SYN-GETRM-01',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-quantstudio',
        gene: 'CYP2D6',
        analyticalState: 'resolved',
        calledDiplotype: '*36+*10/*10',
        copyNumber: 3,
        referenceCertainty: 'confirmed-variant',
      },
      {
        sampleId: 'SYN-GETRM-02',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-quantstudio',
        gene: 'CYP2D6',
        analyticalState: 'ambiguous',
        calledDiplotype: null,
        candidateDiplotypes: ['*1x2/*4', '*1/*4x2'],
        copyNumber: 3,
        referenceCertainty: 'confirmed-variant-unphased-cnv',
      },
      {
        sampleId: 'SYN-GETRM-04',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-quantstudio',
        gene: 'CYP2C19',
        analyticalState: 'resolved',
        calledDiplotype: '*2/*17',
        copyNumber: 2,
        referenceCertainty: 'confirmed-variant',
      },
    ];

    const report = evaluateGetRmConcordance(coveredPanel, observations);
    expect(report.partnerReadinessGate).toBe('PASS');
    expect(report.exactMatchCount).toBe(2);
    expect(report.equivalentCandidateMatchCount).toBe(1);
  });

  it('fails readiness gate on silent *1/*1 assumed-reference false negative (unassayed CYP2C9*8) and Exon 9-only CYP2D6 hybrid miss', () => {
    const degradedObservations: VendorAdapterObservation[] = [
      {
        sampleId: 'SYN-GETRM-01',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-exon9-only',
        gene: 'CYP2D6',
        analyticalState: 'resolved',
        calledDiplotype: '*10/*10', // Missed *36+*10 hybrid because Intron 2/6 probes absent
        copyNumber: 2,
        referenceCertainty: 'confirmed-variant',
      },
      {
        sampleId: 'SYN-GETRM-02',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-exon9-only',
        gene: 'CYP2D6',
        analyticalState: 'ambiguous',
        calledDiplotype: null,
        candidateDiplotypes: ['*1x2/*4', '*1/*4x2'],
        copyNumber: 3,
      },
      {
        sampleId: 'SYN-GETRM-03',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-exon9-only',
        gene: 'CYP2C9',
        analyticalState: 'resolved',
        calledDiplotype: '*1/*1', // Silent false negative on *8
        copyNumber: 2,
        referenceCertainty: 'assumed-reference-not-assayed',
      },
      {
        sampleId: 'SYN-GETRM-04',
        vendor: 'thermo-fisher',
        platform: 'taqman-openarray-exon9-only',
        gene: 'CYP2C19',
        analyticalState: 'resolved',
        calledDiplotype: '*2/*17',
        copyNumber: 2,
      },
    ];

    const report = evaluateGetRmConcordance(SYNTHETIC_GETRM_PANEL, degradedObservations);
    expect(report.partnerReadinessGate).toBe('FAIL');
    expect(report.structuralHybridMissCount).toBe(1);
    expect(report.falseNegativeAssumedRefCount).toBe(1);
    expect(report.caseResults.find((r) => r.sampleId === 'SYN-GETRM-01')?.outcome).toBe('structural-hybrid-miss');
    expect(report.caseResults.find((r) => r.sampleId === 'SYN-GETRM-03')?.outcome).toBe('false-negative-assumed-ref');
  });

  it('validates the full synthetic GeT-RM fixture pack for Illumina DRAGEN and Thermo Fisher 3-probe OpenArray', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const packPath = resolve(__dirname, './fixtures/getrm-synthetic-concordance-pack.json');
    const pack = JSON.parse(readFileSync(packPath, 'utf8')) as {
      referenceCases: unknown[];
      illuminaDragenObservations: unknown[];
      thermoOpenArray3ProbeObservations: unknown[];
    };

    const refs = pack.referenceCases.map((c) => getRmReferenceCaseSchema.parse(c));
    const illuminaObs = pack.illuminaDragenObservations.map((o) => vendorAdapterObservationSchema.parse(o));
    const thermoObs = pack.thermoOpenArray3ProbeObservations.map((o) => vendorAdapterObservationSchema.parse(o));

    const illuminaReport = evaluateGetRmConcordance(refs, illuminaObs);
    expect(illuminaReport.partnerReadinessGate).toBe('PASS');
    expect(illuminaReport.exactMatchCount).toBe(refs.length);

    const thermoReport = evaluateGetRmConcordance(refs, thermoObs);
    expect(thermoReport.partnerReadinessGate).toBe('PASS');
    expect(thermoReport.exactMatchCount).toBe(refs.length - 1);
    expect(thermoReport.equivalentCandidateMatchCount).toBe(1);
  });
});
