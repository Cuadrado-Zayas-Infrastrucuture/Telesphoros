import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ALLOWLISTED_PGX_GENES } from './terminology';

export const ACM_SCHEMA_VERSION = 'acm-1.0' as const;

const nonBlank = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim().length > 0, 'Value cannot be blank.');

const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/);
const isoInstant = z.iso.datetime({ offset: true });
const allowlistedGeneSymbol = z.enum(ALLOWLISTED_PGX_GENES.map((g) => g.symbol) as [string, ...string[]]);

export const BIOGEOGRAPHICAL_GROUPS = [
  'African American/Afro-Caribbean',
  'Sub-Saharan African',
  'Central/South Asian',
  'East Asian',
  'European',
  'Latino',
  'Near Eastern',
  'Oceanian',
  'Unknown/Not-Disclosed',
] as const;
export const biogeographicalGroupSchema = z.enum(BIOGEOGRAPHICAL_GROUPS);
export type BiogeographicalGroup = z.infer<typeof biogeographicalGroupSchema>;

export const acmInterrogatedLocusSchema = z.strictObject({
  rsId: z.string().regex(/^rs\d+$/),
  chrom: z.string().regex(/^chr([1-9]|1[0-9]|2[0-2]|X|Y|M)$/),
  posGrch38: z.number().int().min(1),
  ref: z.string().regex(/^[ACGTN]+$/),
  alt: z.array(z.string().regex(/^[ACGTN]+$/)).min(1),
  taqManAssayId: z
    .string()
    .regex(/^C__\d+_[A-Z0-9]+$/)
    .optional(),
  minDepth: z.number().int().min(1).optional(),
  ampTier: z.enum(['Tier 1', 'Tier 2', 'Beyond Tier 2']).optional(),
  definingAlleles: z.array(nonBlank(40)).min(1),
});
export type AcmInterrogatedLocus = z.infer<typeof acmInterrogatedLocusSchema>;

export const acmCnvProbeRegionSchema = z.strictObject({
  regionName: z.enum(['intron-2', 'intron-6', 'exon-9', '5-prime-flank', '3-prime-flank', 'whole-gene']),
  taqManCnvAssayId: nonBlank(40).optional(),
  chrom: z.string().regex(/^chr([1-9]|1[0-9]|2[0-2]|X|Y|M)$/),
  startGrch38: z.number().int().min(1),
  endGrch38: z.number().int().min(1),
});
export type AcmCnvProbeRegion = z.infer<typeof acmCnvProbeRegionSchema>;

export const acmStructuralHybridsSchema = z.strictObject({
  canDetectWholeGeneDeletionStar5: z.boolean(),
  canDetectDuplication: z.boolean(),
  canPhaseDuplicatedAllele: z.boolean(),
  resolvableHybrids: z.array(z.enum(['*36+*10', '*68+*4', '*13', '*83', '*4N', '*36x2'])),
  unresolvableHybridPolicy: z.enum(['hold-structural-ambiguity', 'emit-multi-candidate-set']),
});

export const acmCnvAndStructuralSchema = z.strictObject({
  supported: z.boolean(),
  method: z.enum(['taqman-copycaller-ddct', 'dragen-cyrius-depth-phasing', 'none']),
  probeRegions: z.array(acmCnvProbeRegionSchema),
  structuralHybrids: acmStructuralHybridsSchema,
});
export type AcmCnvAndStructural = z.infer<typeof acmCnvAndStructuralSchema>;

export const acmResidualRiskEntrySchema = z.strictObject({
  group: biogeographicalGroupSchema,
  missedActionableAlleleFreqSum: z.number().min(0).max(1),
  residualRiskBand: z.enum(['low', 'moderate', 'elevated']),
  topMissedAlleles: z.array(nonBlank(40)).max(5),
});
export type AcmResidualRiskEntry = z.infer<typeof acmResidualRiskEntrySchema>;

export const acmGeneCoverageSchema = z.strictObject({
  gene: allowlistedGeneSymbol,
  hgncId: z.string().regex(/^HGNC:\d+$/),
  coverageMode: z.enum(['targeted-snp-panel', 'targeted-amplicon-ngs', 'wgs-continuous', 'microarray']),
  referenceCallSemantics: z.strictObject({
    defaultReferenceAllele: nonBlank(20).default('*1'),
    confirmedReferenceCriteria: z.enum(['full-coding-and-splice-coverage-min-20x', 'targeted-panel-all-tier1-and-tier2-amp-loci-called', 'targeted-panel-subset-only']),
    unassayedClassification: z.enum(['assumed-reference-not-assayed', 'hold-unassayed']),
    ampTier1Complete: z.boolean().optional(),
    ampTier2Complete: z.boolean().optional(),
  }),
  interrogatedLoci: z.array(acmInterrogatedLocusSchema),
  callableStarAlleles: z.array(nonBlank(40)).min(1),
  untestedClinicallyActionableAlleles: z.array(
    z.strictObject({
      allele: nonBlank(40),
      cpicFunction: z.enum(['No function', 'Decreased function', 'Increased function', 'Uncertain function']),
      ampTier: z.enum(['Tier 1', 'Tier 2', 'Beyond Tier 2']),
    }),
  ),
  cnvAndStructural: acmCnvAndStructuralSchema.optional(),
  residualFalseNegativeRisk: z.strictObject({
    modelVersion: nonBlank(64),
    byBiogeographicalGroup: z.array(acmResidualRiskEntrySchema).min(1),
  }),
});
export type AcmGeneCoverage = z.infer<typeof acmGeneCoverageSchema>;

export const assayCoverageManifestSchema = z.strictObject({
  schemaVersion: z.literal(ACM_SCHEMA_VERSION),
  manifestId: z.string().regex(/^[a-z0-9][a-z0-9._-]{2,95}$/),
  manifestSha256: sha256Hex,
  vendor: z.enum(['thermo-fisher', 'illumina', 'agenabio', 'other']),
  platform: z.enum(['taqman-openarray-quantstudio', 'pharmacoscan-microarray', 'illumina-dragen-wgs', 'illumina-dragen-targeted-ngs', 'illumina-infinium-gda-pgx']),
  kitName: nonBlank(160),
  kitVersion: nonBlank(64),
  callerSoftware: z.strictObject({
    name: nonBlank(80),
    version: nonBlank(40),
    auxiliaryCallers: z
      .array(
        z.strictObject({
          name: nonBlank(80),
          version: nonBlank(40),
          purpose: z.enum(['cnv', 'structural-hybrid', 'phasing', 'hla']),
        }),
      )
      .optional(),
  }),
  referenceAssembly: z.enum(['GRCh38', 'GRCh37']),
  pharmVarVersion: nonBlank(32),
  genes: z.array(acmGeneCoverageSchema).min(1),
  signature: z.strictObject({
    signedBy: nonBlank(120),
    signedAt: isoInstant,
    algorithm: z.literal('ed25519'),
    sig: z.string().min(64).max(512),
  }),
});
export type AssayCoverageManifest = z.infer<typeof assayCoverageManifestSchema>;

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonKeys);
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) sorted[key] = sortJsonKeys(v);
    }
    return sorted;
  }
  return value;
}

/**
 * Computes the deterministic SHA-256 hash over an ACM payload excluding
 * `manifestSha256` and `signature` so tampering with any locus, CNV probe,
 * or risk table is detected deterministically.
 */
export function computeAssayManifestSha256(manifest: Omit<AssayCoverageManifest, 'manifestSha256' | 'signature'>): string {
  const { manifestSha256: _hash, signature: _sig, ...body } = manifest as Record<string, unknown>;
  const canonical = JSON.stringify(sortJsonKeys(body));
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function verifyAssayManifestIntegrity(manifest: AssayCoverageManifest): boolean {
  return computeAssayManifestSha256(manifest) === manifest.manifestSha256;
}

export function lookupResidualFalseNegativeRisk(geneCoverage: AcmGeneCoverage, group: BiogeographicalGroup = 'Unknown/Not-Disclosed'): AcmResidualRiskEntry | null {
  return (
    geneCoverage.residualFalseNegativeRisk.byBiogeographicalGroup.find((entry) => entry.group === group) ??
    geneCoverage.residualFalseNegativeRisk.byBiogeographicalGroup.find((entry) => entry.group === 'Unknown/Not-Disclosed') ??
    null
  );
}

/**
 * Determines whether a CYP2D6 CNV configuration lacks full 3-region coverage
 * (Intron 2 + Intron 6 + Exon 9) and is not a continuous WGS caller, which
 * degrades structural hybrid (*36+*10, *68+*4, *13) detection.
 */
export function isCyp2d6HybridDetectionDegraded(geneCoverage: AcmGeneCoverage): boolean {
  if (geneCoverage.gene !== 'CYP2D6') return false;
  const cnv = geneCoverage.cnvAndStructural;
  if (!cnv || !cnv.supported) return true;
  if (cnv.method === 'dragen-cyrius-depth-phasing') return false;
  const regions = new Set(cnv.probeRegions.map((p) => p.regionName));
  return !(regions.has('intron-2') && regions.has('intron-6') && regions.has('exon-9'));
}

function isHomozygousDefaultReference(diplotype: string, defaultRef: string): boolean {
  const parts = diplotype.split('/').map((p) => p.trim());
  return parts.length === 2 && parts[0] === defaultRef && parts[1] === defaultRef;
}

function hasDiscordantOrNonDiploidCnv(copyNumber: number | null, regionCounts: import('./contracts').PgxCnvRegionCounts | null): boolean {
  if (copyNumber !== null && copyNumber !== 2) return true;
  if (!regionCounts) return false;
  const values = [regionCounts.intron2, regionCounts.intron6, regionCounts.exon9].filter((v): v is number => typeof v === 'number');
  if (values.length === 0) return false;
  return values.some((v) => v !== 2) || new Set(values).size > 1;
}

/**
 * Deterministically binds a `pgx-ingestion-1.0` canonical ingestion result to a
 * signed `AssayCoverageManifest` (`acm-1.0`), producing a fail-closed
 * `pgx-ingestion-1.1` handoff envelope for the private ontology adapter.
 */
export function bindIngestionResultToAssayManifest(
  result: import('./contracts').PgxCanonicalIngestionResult,
  manifest: AssayCoverageManifest,
  options: import('./contracts').BindAssayManifestOptions = {},
): import('./contracts').PgxCanonicalIngestionResultV11 {
  const holdReasons: import('./contracts').PgxHoldReason[] = [...result.holdReasons];

  if (!verifyAssayManifestIntegrity(manifest)) {
    holdReasons.push({
      code: 'assay-manifest-tampered',
      message: `Assay Coverage Manifest ${manifest.manifestId} failed SHA-256 integrity verification.`,
      path: 'assay.manifestSha256',
    });
  }

  if (result.assay.referenceAssembly && result.assay.referenceAssembly.trim().toUpperCase() !== manifest.referenceAssembly.toUpperCase()) {
    holdReasons.push({
      code: 'assay-manifest-mismatch',
      message: `Payload reference assembly (${result.assay.referenceAssembly}) does not match ACM (${manifest.referenceAssembly}).`,
      path: 'assay.referenceAssembly',
    });
  }

  const coverageByGene = new Map<string, AcmGeneCoverage>(manifest.genes.map((g) => [g.gene, g]));
  const findingsV11: import('./contracts').PgxCanonicalFindingV11[] = [];

  for (const finding of result.findings) {
    const coverage = coverageByGene.get(finding.gene);
    const regionCounts = options.cnvRegionCountsByGene?.[finding.gene] ?? null;

    if (!coverage) {
      holdReasons.push({
        code: 'assay-manifest-mismatch',
        message: `Gene ${finding.gene} is not declared in Assay Coverage Manifest ${manifest.manifestId}.`,
        path: `findings.${finding.findingId}`,
      });
      findingsV11.push({
        ...finding,
        referenceCertainty: 'no-call',
        cnvRegionCounts: regionCounts,
        hybridDetectionDegraded: false,
        residualRisk: null,
      });
      continue;
    }

    const failedLoci = new Set((options.failedLociByGene?.[finding.gene] ?? []).map((id) => id.trim()));
    const failedTier1 = coverage.interrogatedLoci.filter((locus) => failedLoci.has(locus.rsId) && locus.ampTier === 'Tier 1');

    const hybridDegraded = isCyp2d6HybridDetectionDegraded(coverage);
    const residualRisk = lookupResidualFalseNegativeRisk(coverage, options.biogeographicalGroup);

    if (failedTier1.length > 0) {
      holdReasons.push({
        code: 'assay-tier1-locus-dropout',
        message: `Tier-1 defining locus dropout for ${finding.gene} (${failedTier1.map((l) => l.rsId).join(', ')}); reference call cannot be assumed.`,
        path: `findings.${finding.findingId}`,
      });
      findingsV11.push({
        ...finding,
        analyticalState: 'no-call',
        referenceCertainty: 'no-call',
        cnvRegionCounts: regionCounts,
        hybridDetectionDegraded: hybridDegraded,
        residualRisk,
      });
      continue;
    }

    if (
      finding.gene === 'CYP2D6' &&
      hybridDegraded &&
      hasDiscordantOrNonDiploidCnv(finding.copyNumber, regionCounts) &&
      coverage.cnvAndStructural?.structuralHybrids.unresolvableHybridPolicy !== 'emit-multi-candidate-set'
    ) {
      holdReasons.push({
        code: 'assay-structural-hybrid-unresolvable',
        message: `CYP2D6 CNV probe coverage in ${manifest.manifestId} lacks full 3-region (Intron 2, Intron 6, Exon 9) probes for non-diploid/discordant copy count.`,
        path: `findings.${finding.findingId}`,
      });
    }

    let referenceCertainty: import('./contracts').PgxReferenceCertainty;
    if (finding.analyticalState === 'no-call' || finding.analyticalState === 'not-tested') {
      referenceCertainty = 'no-call';
    } else if (finding.reportedCall?.kind === 'unresolved' && finding.copyNumber !== null && finding.copyNumber !== 2) {
      referenceCertainty = 'confirmed-variant-unphased-cnv';
    } else if (finding.reportedCall?.kind === 'diplotype' && isHomozygousDefaultReference(finding.reportedCall.value, coverage.referenceCallSemantics.defaultReferenceAllele)) {
      referenceCertainty =
        coverage.coverageMode === 'wgs-continuous' && coverage.referenceCallSemantics.confirmedReferenceCriteria === 'full-coding-and-splice-coverage-min-20x'
          ? 'confirmed-reference'
          : 'assumed-reference-not-assayed';
    } else {
      referenceCertainty = 'confirmed-variant';
    }

    findingsV11.push({
      ...finding,
      referenceCertainty,
      cnvRegionCounts: regionCounts,
      hybridDetectionDegraded: hybridDegraded,
      residualRisk,
    });
  }

  const status = holdReasons.length > 0 ? 'held' : result.status;

  return {
    schemaVersion: 'pgx-ingestion-1.1',
    channel: result.channel,
    status,
    holdReasons,
    synthetic: result.synthetic,
    clinicalUse: result.clinicalUse,
    actionable: result.actionable,
    provenance: result.provenance,
    patientReference: result.patientReference,
    assay: {
      provided: true,
      manifestId: manifest.manifestId,
      manifestSha256: manifest.manifestSha256,
      method: result.assay.method ?? `${manifest.kitName} (${manifest.kitVersion})`,
      referenceAssembly: manifest.referenceAssembly,
      nomenclatureVersion: result.assay.nomenclatureVersion ?? `PharmVar-${manifest.pharmVarVersion}`,
      limitations: result.assay.limitations,
    },
    findings: findingsV11,
    auditAttachments: result.auditAttachments,
  };
}
