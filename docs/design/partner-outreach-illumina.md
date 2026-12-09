# Partner Technical & Commercial Brief — Illumina (Wave 2)

**Prepared by:** Cuadrado Zayas Infrastructure LLC (Telesphoros PGx CDS)  
**Target Platform:** Targeted NGS / TruSeq PCR-Free WGS / Infinium GDA-PGx + DRAGEN PGx Star Allele Caller & Cyrius  
**Clinical Wedge:** Enterprise Preemptive Population Health, Academic Medical Centers & Oncology Reflex PGx  
**Status:** Synthetic pre-clinical architecture brief (`clinicalUse: "not-approved"` until clinical sign-off)

---

## 1. Executive Value Proposition (For Business Development)

DRAGEN generates highly accurate, phased PGx star-allele and *CYP2D6* Cyrius structural hybrid calls at near-zero marginal compute cost during existing WGS/NGS runs. Yet health systems struggle to monetize clinical utility because static PGx PDF/JSON files sit buried in the EHR and go stale as CPIC/DPWG/FDA guidelines evolve.

**Telesphoros turns static DRAGEN PGx JSON into a longitudinal, FDA 2026 Non-Device CDS enterprise asset:**
- **True `Confirmed reference (*1)` Differentiation (`acm-1.0`):** Surfaces continuous ≥20x coding coverage as `Confirmed reference (*1)` with low residual false-negative risk — giving Illumina NGS a clear clinical defensibility edge over narrow targeted SNP panels.
- **Automated Retroactive Re-Interpretation (`pgx.retroactive-reinterpret`):** Re-evaluates stored patient genotypes whenever signed CPIC/DPWG/FDA guidelines update and emits audit-stamped FHIR R4 `DetectedIssue` alerts (`CPIC_Version + Ontology_Hash + Manifest_Hash`).
- **Point-of-Care EHR Lock-In (`CDS Hooks 2.0`):** Delivers non-directive, multi-option `order-select` / `order-sign` replacement cards with full FDA Criterion 4 independent review basis.

---

## 2. Technical Asks (For DRAGEN & Clinical Genomics R&D)

To certify the private Illumina adapter against Telesphoros's open `acm-1.0` and `pgx-ingestion-1.1` contracts:

1. **DRAGEN PGx Star Allele Caller JSON Schema Stability (v4.2+):**
   - Versioned contract for `*.star_allele.json` / `*.targeted.json`, Cyrius structural hybrid calls (`*36+*10`, `*68+*4`, `*13`, `*83`), duplication phasing confidence, and per-locus depth/QC (`DP`, `GQ`).
   - **FDA 2026 Criterion 1 Firewall:** Telesphoros ingests **only** discrete DRAGEN-finalized star-allele/CNV/QC outputs — never raw FASTQ, BAM, CRAM, or `.idat` intensity signals.
2. **Callable Target BED & Paralog Masking Metadata (GRCh38):**
   - Machine-readable callable intervals across PharmVar Tier-1 pharmacogenes so Telesphoros can deterministically certify `confirmed-reference` vs. `assumed-reference-not-assayed`.
3. **Coriell GeT-RM & Platinum Genomes Reference Outputs:**
   - DRAGEN PGx JSON outputs across GeT-RM reference lines for automated regression testing via `evaluateGetRmConcordance`.

---

## 3. Joint Integration Milestone (60-Day Technical Proof)

1. **Week 1–2:** Exchange DRAGEN v4.2+ JSON schema, callable target BED, and GeT-RM reference outputs.
2. **Week 3–4:** Verify 100% concordance in `evaluateGetRmConcordance` (including phased *CYP2D6* duplications and structural hybrids) and `confirmed-reference` ACM signing.
3. **Week 5–8:** Demonstrate longitudinal guideline update re-interpretation (`pgx.retroactive-reinterpret` → FHIR `DetectedIssue`) and `order-select` CDS Hooks replacement cards in a synthetic EHR sandbox.
