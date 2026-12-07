# Partner Adapter Readiness & Coriell GeT-RM Concordance Specification

**Status:** Approved architecture milestone (Pillar 3 — synthetic validation only; no production vendor credentials or clinical sign-off)  
**Date:** 2026-12-07  
**Scope:** Public, vendor-agnostic readiness criteria, FDA Criterion 1 boundary, technical/commercial partner asks, and deterministic Coriell GeT-RM concordance evaluation (`packages/fhir-utils/src/partner-concordance.ts`). Proprietary vendor file parsers live strictly in the private repository.

---

## 1. Sequenced Partner Strategy

| Wave | Partner & Wet-Lab Platform | Target Clinical Workflow | Strategic Rationale |
| :---: | :--- | :--- | :--- |
| **Wave 1 (First)** | **Thermo Fisher Scientific** — TaqMan OpenArray 158-Assay Panel / QuantStudio 12K Flex + TaqMan Genotyper / CopyCaller (3-region CNV) / AlleleTyper | **1–2 day acute-care hospital lab** (cardiology PCI/clopidogrel, inpatient psychiatry SSRIs/TCAs, perioperative opioids) | 4–6 hr wet-lab run fits 24–48h turnaround with low batch minimum; idle post-COVID QuantStudio hospital footprint; high bioinformatics friction (`AlleleTyper` + `CopyCaller` CSV reconciliation) creates a strong software moat and recurring reagent pull-through. |
| **Wave 2 (Second)** | **Illumina** — Targeted NGS / TruSeq PCR-Free WGS / Infinium GDA-PGx + DRAGEN PGx Star Allele Caller / Cyrius | **Preemptive population health & academic medical centers** | Structured JSON/gVCF ingestion with built-in Cyrius *CYP2D6* structural phasing and true `confirmed-reference` (`*1`) coverage; longer 24–72h batch TAT fits preemptive cohorts rather than stat inpatient workflows. |

---

## 2. FDA 2026 Criterion 1 Firewall (Signal vs. Discrete Observation)

To preserve 21st Century Cures Act § 3060 Non-Device CDS status, Telesphoros enforces a strict boundary between upstream IVD/LDT bioinformatics callers and Telesphoros ingestion:

- **Upstream Lab / Vendor Caller (NEVER ingested by Telesphoros):** Raw TaqMan `.eds` fluorescence curves, CopyCaller raw $C_T$ amplification traces, Illumina FASTQ/BAM/CRAM alignments, or raw array intensity `.idat` files.
- **Telesphoros Ingestion Boundary (Discrete Only):** Lab-finalized discrete star-allele diplotypes (or unphased multi-candidate sets), discrete per-region CNV copy counts (`intron2`, `intron6`, `exon9`), QC-failed `rsID` dropout lists, and signed Assay Coverage Manifest (`acm-1.0`) SHA-256 references.

---

## 3. Technical Asks (Partner Bioinformatics & R&D Teams)

### Thermo Fisher Scientific
1. **Machine-Readable Panel Manifest Feed (JSON/BED, GRCh38):** Signed kit SKU & version mapping exact `TaqMan Assay ID` (`C__*`), `rsID`, GRCh38 coordinates, and PharmVar allele definitions.
2. **AlleleTyper + CopyCaller Export Schema Stability:** Deterministic CSV/JSON output contract covering *CYP2D6* Intron 2 (`Hs04083572_cn`), Intron 6 (`Hs04502391_cn`), and Exon 9 (`Hs00010001_cn`) copy counts and QC flags (zero `.eds` binary dependency).
3. **Coriell GeT-RM Reference Validation Outputs:** Raw AlleleTyper + CopyCaller exports across GeT-RM consensus cell lines, specifically including *CYP2D6* `*36+*10`, `*68+*4`, `*5`, `*1x2/*2`, `*17`, and `*29`.

### Illumina
1. **DRAGEN PGx Star Allele Caller JSON Schema Stability (v4.2+):** Versioned contract for `*.star_allele.json` / `*.targeted.json`, Cyrius structural hybrid calls, and per-locus depth/QC metrics (`DP`, `GQ`).
2. **Callable Target BED + Paralog Masking Metadata:** Machine-readable callable intervals across PharmVar Tier-1 pharmacogenes to distinguish `confirmed-reference` from `assumed-reference-not-assayed`.
3. **GeT-RM Concordance Outputs:** DRAGEN PGx JSON outputs on GeT-RM reference lines for automated CI regression testing.

---

## 4. Commercial Value Proposition (Partner Business Development)

- **Thermo Fisher BD:** Turn idle post-COVID QuantStudio installations into recurring high-margin OpenArray consumable pull-through by removing the 12–18 month hospital EHR/bioinformatics/LCD adoption bottleneck.
- **Illumina BD:** Monetize near-zero marginal compute DRAGEN PGx calls as a longitudinal, FDA Non-Device CDS enterprise asset with automated guideline re-interpretation over time.

---

## 5. Coriell GeT-RM Concordance Acceptance Criteria

Every partner adapter must pass the deterministic concordance evaluator (`evaluateGetRmConcordance` in `packages/fhir-utils/src/partner-concordance.ts`) across synthetic/GeT-RM reference archetypes before entering clinical sign-off:

- **`discordantCount === 0`:** Zero false star-allele mismatches.
- **`falseNegativeAssumedRefCount === 0`:** Zero silent `*1/*1` false negatives on AMP Tier-1 actionable variants (if a panel does not interrogate a locus, the ACM must explicitly declare it untested and surface residual risk rather than certifying full coverage).
- **`structuralHybridMissCount === 0`:** Zero missed *CYP2D6* structural hybrids (`*36+*10`, `*68+*4`, `*13`, `*5`) when the manifest claims hybrid resolution.
- **Unphased Candidate Sets Allowed Only When Honest:** Multi-candidate sets (e.g., `["*1x2/*4", "*1/*4x2"]`) that contain the true consensus diplotype are counted as `equivalentCandidateMatchCount` and routed to the Ambiguity-to-Action Resolver.
