# Partner Technical & Commercial Brief — Thermo Fisher Scientific (Wave 1)

**Prepared by:** Cuadrado Zayas Infrastructure LLC (Telesphoros PGx CDS)  
**Target Platform:** QuantStudio 12K Flex / TaqMan OpenArray PGx 158-Assay Panel + TaqMan Genotyper / CopyCaller (3-Region CNV) / AlleleTyper  
**Clinical Wedge:** 1–2 Day Acute-Care Hospital PGx (Cardiology PCI/Clopidogrel, Inpatient Psychiatry SSRIs/TCAs, Perioperative Opioids)  
**Status:** Synthetic pre-clinical architecture brief (`clinicalUse: "not-approved"` until clinical sign-off)

---

## 1. Executive Value Proposition (For Business Development)

Hospital molecular pathology labs already have installed QuantStudio capacity from post-COVID capital deployments and want to launch high-margin 24–48 hour in-house PGx testing. Deals routinely stall 12–18 months at the **EHR & bioinformatics wall**: labs lack deterministic middleware to reconcile `AlleleTyper` + `CopyCaller` CSV outputs, surface `*1` panel coverage limitations, justify CMS MolDX LCD medical necessity before ordering, and deliver FDA 2026 Non-Device CDS alerts inside Epic/Cerner.

**Telesphoros is the turnkey software pull-through layer for OpenArray consumables:**
- **Pre-Test LCD Gatekeeper (`CDS Hooks 2.0` `patient-view`):** Identifies untested patients on CPIC Level A drugs with qualifying `ICD-10-CM` diagnoses and generates 1-click expedited PGx `ServiceRequest` orders with CPT/LCD medical-necessity attestations — directly driving recurring OpenArray plate volume.
- **Assay-Aware Clinical Defensibility (`acm-1.0`):** Explicitly distinguishes `Confirmed reference (*1)` from `Assumed reference (*1 — not assayed)` with ancestry-stratified residual false-negative risk, eliminating hospital liability concerns over targeted SNP panels.
- **Zero-Noise Ambiguity Resolution:** Routes unphased *CYP2D6* duplication candidate sets (`*1x2/*4` vs `*1/*4x2`) through deterministic action-equivalence resolution so pharmacists only review genuinely divergent prescribing actions.

---

## 2. Technical Asks (For Bioinformatics & R&D Teams)

To certify the private Thermo Fisher adapter against Telesphoros's open `acm-1.0` and `pgx-ingestion-1.1` contracts:

1. **Signed Machine-Readable Panel Manifest Feed (GRCh38 JSON/BED):**
   - Exact `TaqMan Assay ID` (`C__*`), `rsID`, GRCh38 coordinates, ref/alt alleles, AMP Tier 1/2 mapping, and PharmVar allele definitions per kit SKU and version.
2. **AlleleTyper + CopyCaller Export Schema Stability:**
   - Guaranteed deterministic CSV/JSON export contract for discrete star-allele calls, QC-failed locus `rsID` dropout lists, and 3-region *CYP2D6* CNV copy counts (`intron-2` `Hs04083572_cn`, `intron-6` `Hs04502391_cn`, `exon-9` `Hs00010001_cn`).
   - **FDA 2026 Criterion 1 Firewall:** Telesphoros intentionally **never** ingests raw `.eds` fluorescence curves or raw $C_T$ amplification traces — only lab-finalized discrete calls produced by Thermo Fisher's upstream caller.
3. **Coriell GeT-RM Reference Validation Outputs:**
   - AlleleTyper + CopyCaller exports across GeT-RM consensus cell lines (specifically *CYP2D6* `*36+*10`, `*68+*4`, `*5`, `*1x2/*4`, `*17`, `*29`; *CYP2C19* `*2/*17`; *CYP2C9* `*8/*11`) for automated concordance verification (`evaluateGetRmConcordance`).

---

## 3. Joint Pilot Milestone (60-Day Technical Proof)

1. **Week 1–2:** Exchange signed GRCh38 OpenArray 158 manifest feed and synthetic/GeT-RM AlleleTyper + CopyCaller exports.
2. **Week 3–4:** Run automated `evaluateGetRmConcordance` gate (0 discordant calls, 0 silent `*1/*1` false negatives on interrogated Tier-1 loci, 0 missed 3-probe *CYP2D6* hybrids).
3. **Week 5–8:** End-to-end synthetic EHR sandbox demo (`patient-view` LCD order → OpenArray result ingest with `acm-1.0` SHA-256 → `order-select` 1-click multi-option replacement card).
