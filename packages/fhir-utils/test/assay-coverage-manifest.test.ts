import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACM_SCHEMA_VERSION,
  PGX_INGESTION_SCHEMA_VERSION,
  PGX_INGESTION_V1_1_SCHEMA_VERSION,
  assayCoverageManifestSchema,
  bindIngestionResultToAssayManifest,
  computeAssayManifestSha256,
  isCyp2d6HybridDetectionDegraded,
  lookupResidualFalseNegativeRisk,
  pgxCanonicalIngestionResultV11Schema,
  verifyAssayManifestIntegrity,
  type AssayCoverageManifest,
  type PgxCanonicalIngestionResult,
} from '../src/index';

const SYNTHETIC_SIG = {
  signedBy: 'synthetic-clinical-reviewer@telesphoros.example',
  signedAt: '2026-12-07T00:00:00Z',
  algorithm: 'ed25519' as const,
  sig: 'a'.repeat(128),
};

function signSyntheticManifest(body: Omit<AssayCoverageManifest, 'manifestSha256' | 'signature'>): AssayCoverageManifest {
  const manifestSha256 = computeAssayManifestSha256(body);
  return assayCoverageManifestSchema.parse({
    ...body,
    manifestSha256,
    signature: SYNTHETIC_SIG,
  });
}

function makeThermoFisherOpenArrayManifest(options: { exon9Only?: boolean } = {}): AssayCoverageManifest {
  const cnvProbes = options.exon9Only
    ? [
        {
          regionName: 'exon-9' as const,
          taqManCnvAssayId: 'Hs00010001_cn',
          chrom: 'chr22',
          startGrch38: 42126500,
          endGrch38: 42126700,
        },
      ]
    : [
        {
          regionName: 'intron-2' as const,
          taqManCnvAssayId: 'Hs04083572_cn',
          chrom: 'chr22',
          startGrch38: 42129600,
          endGrch38: 42129800,
        },
        {
          regionName: 'intron-6' as const,
          taqManCnvAssayId: 'Hs04502391_cn',
          chrom: 'chr22',
          startGrch38: 42127600,
          endGrch38: 42127800,
        },
        {
          regionName: 'exon-9' as const,
          taqManCnvAssayId: 'Hs00010001_cn',
          chrom: 'chr22',
          startGrch38: 42126500,
          endGrch38: 42126700,
        },
      ];

  return signSyntheticManifest({
    schemaVersion: ACM_SCHEMA_VERSION,
    manifestId: options.exon9Only ? 'syn-thermo-openarray-158-exon9only-v2.1' : 'syn-thermo-openarray-158-v2.1-grch38',
    vendor: 'thermo-fisher',
    platform: 'taqman-openarray-quantstudio',
    kitName: 'Synthetic TaqMan OpenArray PGx 158-Assay Panel',
    kitVersion: '2.1-synthetic',
    callerSoftware: {
      name: 'AlleleTyper',
      version: '1.0-synthetic',
      auxiliaryCallers: [{ name: 'CopyCaller', version: '2.1-synthetic', purpose: 'cnv' }],
    },
    referenceAssembly: 'GRCh38',
    pharmVarVersion: '6.1.2',
    genes: [
      {
        gene: 'CYP2D6',
        hgncId: 'HGNC:2625',
        coverageMode: 'targeted-snp-panel',
        referenceCallSemantics: {
          defaultReferenceAllele: '*1',
          confirmedReferenceCriteria: 'targeted-panel-all-tier1-and-tier2-amp-loci-called',
          unassayedClassification: 'assumed-reference-not-assayed',
          ampTier1Complete: true,
          ampTier2Complete: false,
        },
        interrogatedLoci: [
          {
            rsId: 'rs3892097',
            chrom: 'chr22',
            posGrch38: 42128945,
            ref: 'C',
            alt: ['T'],
            taqManAssayId: 'C__27102431_D0',
            ampTier: 'Tier 1',
            definingAlleles: ['*4'],
          },
          {
            rsId: 'rs1065852',
            chrom: 'chr22',
            posGrch38: 42130692,
            ref: 'G',
            alt: ['A'],
            taqManAssayId: 'C__11484460_40',
            ampTier: 'Tier 1',
            definingAlleles: ['*4', '*10'],
          },
        ],
        callableStarAlleles: ['*1', '*2', '*4', '*5', '*10', '*17', '*41'],
        untestedClinicallyActionableAlleles: [{ allele: '*29', cpicFunction: 'Decreased function', ampTier: 'Tier 1' }],
        cnvAndStructural: {
          supported: true,
          method: 'taqman-copycaller-ddct',
          probeRegions: cnvProbes,
          structuralHybrids: {
            canDetectWholeGeneDeletionStar5: true,
            canDetectDuplication: true,
            canPhaseDuplicatedAllele: false,
            resolvableHybrids: options.exon9Only ? [] : ['*36+*10', '*68+*4', '*13'],
            unresolvableHybridPolicy: 'hold-structural-ambiguity',
          },
        },
        residualFalseNegativeRisk: {
          modelVersion: 'syn-risk-2026.1',
          byBiogeographicalGroup: [
            {
              group: 'Sub-Saharan African',
              missedActionableAlleleFreqSum: 0.14,
              residualRiskBand: 'elevated',
              topMissedAlleles: ['*29'],
            },
            {
              group: 'European',
              missedActionableAlleleFreqSum: 0.015,
              residualRiskBand: 'low',
              topMissedAlleles: ['*29'],
            },
            {
              group: 'Unknown/Not-Disclosed',
              missedActionableAlleleFreqSum: 0.08,
              residualRiskBand: 'moderate',
              topMissedAlleles: ['*29'],
            },
          ],
        },
      },
      {
        gene: 'CYP2C9',
        hgncId: 'HGNC:2623',
        coverageMode: 'targeted-snp-panel',
        referenceCallSemantics: {
          defaultReferenceAllele: '*1',
          confirmedReferenceCriteria: 'targeted-panel-subset-only',
          unassayedClassification: 'assumed-reference-not-assayed',
          ampTier1Complete: false,
          ampTier2Complete: false,
        },
        interrogatedLoci: [
          {
            rsId: 'rs1799853',
            chrom: 'chr10',
            posGrch38: 94942290,
            ref: 'C',
            alt: ['T'],
            taqManAssayId: 'C__25625805_10',
            ampTier: 'Tier 1',
            definingAlleles: ['*2'],
          },
          {
            rsId: 'rs1057910',
            chrom: 'chr10',
            posGrch38: 94981296,
            ref: 'A',
            alt: ['C'],
            taqManAssayId: 'C__27104892_10',
            ampTier: 'Tier 1',
            definingAlleles: ['*3'],
          },
        ],
        callableStarAlleles: ['*1', '*2', '*3'],
        untestedClinicallyActionableAlleles: [
          { allele: '*8', cpicFunction: 'Decreased function', ampTier: 'Tier 1' },
          { allele: '*11', cpicFunction: 'Decreased function', ampTier: 'Tier 1' },
        ],
        residualFalseNegativeRisk: {
          modelVersion: 'syn-risk-2026.1',
          byBiogeographicalGroup: [
            {
              group: 'Sub-Saharan African',
              missedActionableAlleleFreqSum: 0.11,
              residualRiskBand: 'elevated',
              topMissedAlleles: ['*8', '*11'],
            },
            {
              group: 'European',
              missedActionableAlleleFreqSum: 0.004,
              residualRiskBand: 'low',
              topMissedAlleles: ['*11'],
            },
            {
              group: 'Unknown/Not-Disclosed',
              missedActionableAlleleFreqSum: 0.06,
              residualRiskBand: 'moderate',
              topMissedAlleles: ['*8', '*11'],
            },
          ],
        },
      },
    ],
  });
}

function makeIlluminaDragenWgsManifest(): AssayCoverageManifest {
  return signSyntheticManifest({
    schemaVersion: ACM_SCHEMA_VERSION,
    manifestId: 'syn-illumina-dragen-wgs-v4.2-grch38',
    vendor: 'illumina',
    platform: 'illumina-dragen-wgs',
    kitName: 'Synthetic Illumina TruSeq PCR-Free WGS + DRAGEN PGx',
    kitVersion: '4.2-synthetic',
    callerSoftware: {
      name: 'DRAGEN PGx Star Allele Caller',
      version: '4.2.4',
      auxiliaryCallers: [{ name: 'Cyrius', version: '1.1.1', purpose: 'structural-hybrid' }],
    },
    referenceAssembly: 'GRCh38',
    pharmVarVersion: '6.1.2',
    genes: [
      {
        gene: 'CYP2C9',
        hgncId: 'HGNC:2623',
        coverageMode: 'wgs-continuous',
        referenceCallSemantics: {
          defaultReferenceAllele: '*1',
          confirmedReferenceCriteria: 'full-coding-and-splice-coverage-min-20x',
          unassayedClassification: 'hold-unassayed',
          ampTier1Complete: true,
          ampTier2Complete: true,
        },
        interrogatedLoci: [
          {
            rsId: 'rs1799853',
            chrom: 'chr10',
            posGrch38: 94942290,
            ref: 'C',
            alt: ['T'],
            minDepth: 20,
            ampTier: 'Tier 1',
            definingAlleles: ['*2'],
          },
        ],
        callableStarAlleles: ['*1', '*2', '*3', '*5', '*6', '*8', '*11'],
        untestedClinicallyActionableAlleles: [],
        residualFalseNegativeRisk: {
          modelVersion: 'syn-risk-2026.1',
          byBiogeographicalGroup: [
            {
              group: 'Unknown/Not-Disclosed',
              missedActionableAlleleFreqSum: 0.001,
              residualRiskBand: 'low',
              topMissedAlleles: [],
            },
          ],
        },
      },
      {
        gene: 'CYP2D6',
        hgncId: 'HGNC:2625',
        coverageMode: 'wgs-continuous',
        referenceCallSemantics: {
          defaultReferenceAllele: '*1',
          confirmedReferenceCriteria: 'full-coding-and-splice-coverage-min-20x',
          unassayedClassification: 'hold-unassayed',
          ampTier1Complete: true,
          ampTier2Complete: true,
        },
        interrogatedLoci: [
          {
            rsId: 'rs3892097',
            chrom: 'chr22',
            posGrch38: 42128945,
            ref: 'C',
            alt: ['T'],
            minDepth: 20,
            ampTier: 'Tier 1',
            definingAlleles: ['*4'],
          },
        ],
        callableStarAlleles: ['*1', '*2', '*4', '*5', '*10', '*17', '*29', '*36+*10', '*68+*4'],
        untestedClinicallyActionableAlleles: [],
        cnvAndStructural: {
          supported: true,
          method: 'dragen-cyrius-depth-phasing',
          probeRegions: [
            {
              regionName: 'whole-gene',
              chrom: 'chr22',
              startGrch38: 42126499,
              endGrch38: 42130810,
            },
          ],
          structuralHybrids: {
            canDetectWholeGeneDeletionStar5: true,
            canDetectDuplication: true,
            canPhaseDuplicatedAllele: true,
            resolvableHybrids: ['*36+*10', '*68+*4', '*13', '*83'],
            unresolvableHybridPolicy: 'emit-multi-candidate-set',
          },
        },
        residualFalseNegativeRisk: {
          modelVersion: 'syn-risk-2026.1',
          byBiogeographicalGroup: [
            {
              group: 'Unknown/Not-Disclosed',
              missedActionableAlleleFreqSum: 0.002,
              residualRiskBand: 'low',
              topMissedAlleles: [],
            },
          ],
        },
      },
    ],
  });
}

function makeBaseIngestionV10(overrides: Partial<PgxCanonicalIngestionResult> = {}): PgxCanonicalIngestionResult {
  return {
    schemaVersion: PGX_INGESTION_SCHEMA_VERSION,
    channel: 'fhir-r4-genomics-3.0.0',
    status: 'ready',
    holdReasons: [],
    synthetic: true,
    clinicalUse: 'not-approved',
    actionable: false,
    provenance: {
      rawPayloadSha256: 'b'.repeat(64),
      rawPayloadBytes: 4096,
      sourceReportId: 'SYN-PGX-RPT-001',
      placerOrderNumber: 'SYN-ORD-001',
      fillerOrderNumber: 'SYN-FILL-001',
      laboratoryId: 'SYN-LAB-001',
      issuedAt: '2026-12-07T12:00:00Z',
      receivedAt: '2026-12-07T12:00:05Z',
      reportStatus: 'final',
      fhirProfile: 'http://hl7.org/fhir/uv/genomics-reporting/StructureDefinition/genomic-report|3.0.0',
    },
    patientReference: 'Patient/SYN-PAT-001',
    assay: {
      provided: true,
      method: 'Synthetic PGx Panel',
      referenceAssembly: 'GRCh38',
      nomenclatureVersion: 'PharmVar-6.1.2',
      limitations: ['Synthetic test fixture only.'],
    },
    findings: [
      {
        findingId: 'obs-cyp2c9',
        gene: 'CYP2C9',
        hgncId: 'HGNC:2623',
        loincCode: '81247-9',
        status: 'final',
        analyticalState: 'resolved',
        reportedCall: {
          kind: 'diplotype',
          originalText: 'CYP2C9 *1/*1',
          value: '*1/*1',
          copyNumber: 2,
        },
        labPhenotype: 'Normal Metabolizer',
        labActivityScore: 2.0,
        copyNumber: 2,
        limitations: [],
        sourceObservationRef: 'Observation/SYN-OBS-CYP2C9',
      },
    ],
    auditAttachments: [],
    ...overrides,
  };
}

describe('Assay Coverage Manifest (ACM v1.0) & pgx-ingestion-1.1 handoff', () => {
  it('ships a valid Draft 2020-12 JSON Schema for acm-1.0', () => {
    const schemaPath = resolve(__dirname, '../schemas/assay-coverage-manifest-1.0.schema.json');
    const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.required).toContain('manifestSha256');
    expect(schema.required).toContain('genes');
  });

  it('distinguishes confirmed-reference (DRAGEN WGS) from assumed-reference-not-assayed (OpenArray 158) with ancestry residual risk', () => {
    const thermo = makeThermoFisherOpenArrayManifest();
    const illumina = makeIlluminaDragenWgsManifest();
    const base = makeBaseIngestionV10();

    expect(verifyAssayManifestIntegrity(thermo)).toBe(true);
    expect(verifyAssayManifestIntegrity(illumina)).toBe(true);

    const thermoV11 = pgxCanonicalIngestionResultV11Schema.parse(bindIngestionResultToAssayManifest(base, thermo, { biogeographicalGroup: 'Sub-Saharan African' }));
    expect(thermoV11.schemaVersion).toBe(PGX_INGESTION_V1_1_SCHEMA_VERSION);
    expect(thermoV11.status).toBe('ready');
    expect(thermoV11.findings[0]?.referenceCertainty).toBe('assumed-reference-not-assayed');
    expect(thermoV11.findings[0]?.residualRisk?.residualRiskBand).toBe('elevated');
    expect(thermoV11.findings[0]?.residualRisk?.topMissedAlleles).toEqual(['*8', '*11']);

    const illuminaV11 = pgxCanonicalIngestionResultV11Schema.parse(bindIngestionResultToAssayManifest(base, illumina, { biogeographicalGroup: 'Sub-Saharan African' }));
    expect(illuminaV11.status).toBe('ready');
    expect(illuminaV11.findings[0]?.referenceCertainty).toBe('confirmed-reference');
    expect(illuminaV11.findings[0]?.residualRisk?.residualRiskBand).toBe('low');
  });

  it('fails closed with assay-manifest-tampered when manifestSha256 does not match canonical content', () => {
    const thermo = makeThermoFisherOpenArrayManifest();
    const tampered: AssayCoverageManifest = {
      ...thermo,
      kitVersion: '2.1-tampered',
    };
    expect(verifyAssayManifestIntegrity(tampered)).toBe(false);

    const v11 = bindIngestionResultToAssayManifest(makeBaseIngestionV10(), tampered);
    expect(v11.status).toBe('held');
    expect(v11.holdReasons.some((r) => r.code === 'assay-manifest-tampered')).toBe(true);
  });

  it('fails closed with assay-manifest-mismatch on GRCh37 vs GRCh38 assembly mismatch', () => {
    const thermo = makeThermoFisherOpenArrayManifest();
    const base = makeBaseIngestionV10({
      assay: {
        provided: true,
        method: 'Synthetic PGx Panel',
        referenceAssembly: 'GRCh37',
        nomenclatureVersion: 'PharmVar-6.1.2',
        limitations: [],
      },
    });

    const v11 = bindIngestionResultToAssayManifest(base, thermo);
    expect(v11.status).toBe('held');
    expect(v11.holdReasons.some((r) => r.code === 'assay-manifest-mismatch')).toBe(true);
  });

  it('forces no-call and holds with assay-tier1-locus-dropout when a Tier-1 SNP fails QC', () => {
    const thermo = makeThermoFisherOpenArrayManifest();
    const base = makeBaseIngestionV10({
      findings: [
        {
          findingId: 'obs-cyp2d6',
          gene: 'CYP2D6',
          hgncId: 'HGNC:2625',
          loincCode: '81247-9',
          status: 'final',
          analyticalState: 'resolved',
          reportedCall: {
            kind: 'diplotype',
            originalText: 'CYP2D6 *1/*1',
            value: '*1/*1',
            copyNumber: 2,
          },
          labPhenotype: 'Normal Metabolizer',
          labActivityScore: 2.0,
          copyNumber: 2,
          limitations: [],
          sourceObservationRef: 'Observation/SYN-OBS-CYP2D6',
        },
      ],
    });

    const v11 = bindIngestionResultToAssayManifest(base, thermo, {
      failedLociByGene: { CYP2D6: ['rs3892097'] },
    });
    expect(v11.status).toBe('held');
    expect(v11.holdReasons.some((r) => r.code === 'assay-tier1-locus-dropout')).toBe(true);
    expect(v11.findings[0]?.analyticalState).toBe('no-call');
    expect(v11.findings[0]?.referenceCertainty).toBe('no-call');
  });

  it('detects CYP2D6 Exon 9-only CNV degradation and holds on non-diploid or discordant CNV counts', () => {
    const full3Probe = makeThermoFisherOpenArrayManifest({ exon9Only: false });
    const exon9Only = makeThermoFisherOpenArrayManifest({ exon9Only: true });
    const drgn = makeIlluminaDragenWgsManifest();

    expect(isCyp2d6HybridDetectionDegraded(full3Probe.genes[0]!)).toBe(false);
    expect(isCyp2d6HybridDetectionDegraded(exon9Only.genes[0]!)).toBe(true);
    expect(isCyp2d6HybridDetectionDegraded(drgn.genes[1]!)).toBe(false);

    const baseUnphasedCnv = makeBaseIngestionV10({
      findings: [
        {
          findingId: 'obs-cyp2d6-cnv',
          gene: 'CYP2D6',
          hgncId: 'HGNC:2625',
          loincCode: '81247-9',
          status: 'final',
          analyticalState: 'ambiguous',
          reportedCall: {
            kind: 'unresolved',
            originalText: 'CYP2D6 *1/*4 (CN=3)',
            candidates: ['*1x2/*4', '*1/*4x2'],
          },
          labPhenotype: null,
          labActivityScore: null,
          copyNumber: 3,
          limitations: ['Duplicated allele phase undetermined'],
          sourceObservationRef: 'Observation/SYN-OBS-CYP2D6-CNV',
        },
      ],
    });

    // Full 3-probe OpenArray preserves unphased duplication candidates for Pillar 2 resolver
    const fullV11 = pgxCanonicalIngestionResultV11Schema.parse(
      bindIngestionResultToAssayManifest(baseUnphasedCnv, full3Probe, {
        cnvRegionCountsByGene: { CYP2D6: { intron2: 3, intron6: 3, exon9: 3 } },
      }),
    );
    expect(fullV11.status).toBe('ready');
    expect(fullV11.findings[0]?.referenceCertainty).toBe('confirmed-variant-unphased-cnv');
    expect(fullV11.findings[0]?.hybridDetectionDegraded).toBe(false);
    expect(fullV11.findings[0]?.cnvRegionCounts).toEqual({ intron2: 3, intron6: 3, exon9: 3 });

    // Exon 9-only OpenArray holds on non-diploid CYP2D6 CNV
    const degradedV11 = bindIngestionResultToAssayManifest(baseUnphasedCnv, exon9Only, {
      cnvRegionCountsByGene: { CYP2D6: { exon9: 3 } },
    });
    expect(degradedV11.status).toBe('held');
    expect(degradedV11.holdReasons.some((r) => r.code === 'assay-structural-hybrid-unresolvable')).toBe(true);
    expect(degradedV11.findings[0]?.hybridDetectionDegraded).toBe(true);
  });

  it('falls back to Unknown/Not-Disclosed residual risk when biogeographical group is not present in manifest', () => {
    const thermo = makeThermoFisherOpenArrayManifest();
    const fallback = lookupResidualFalseNegativeRisk(thermo.genes[0]!, 'Oceanian');
    expect(fallback?.group).toBe('Unknown/Not-Disclosed');
    expect(fallback?.residualRiskBand).toBe('moderate');
  });
});
