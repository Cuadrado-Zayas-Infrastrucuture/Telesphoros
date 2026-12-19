# Lab partner integration guide

**Status:** synthetic-only. Everything in this guide describes the synthetic, non-production integration. No real patient data, no live dispatch, no clinical use. See [Boundaries](#boundaries-what-is-not-built-yet) for the conditions that must hold before any real report flows.

**Audience:** a laboratory evaluating an integration with Telesphoros, and the Telesphoros engineer working with them. This guide assembles, in one place, what already exists in the repository. It does not duplicate the sources it links to; where this guide and a linked source disagree, the source governs.

**Strategy:** [ADR 0002](adr/0002-structured-pgx-report-ingestion.md) (accepted 2026-12-13) — Telesphoros standardizes on one canonical structured JSON report contract. External laboratory inputs are converted into structured revisions only through thin, deterministic, fail-closed adapters. PDF is a visual format, not a data exchange format; probabilistic or vision-LLM extraction of genotypes from PDFs is prohibited. The PDF capture path, where it exists, remains strictly deterministic and requires explicit reviewer capture acceptance before evaluation; it is not the primary scaling path for new laboratory integrations.

## The canonical contract

One schema covers both channels: [`packages/fhir-utils/src/contracts.ts`](../packages/fhir-utils/src/contracts.ts) defines `pgx-ingestion-1.0` and `pgx-ingestion-1.1`.

- **Channels:** `fhir-r4-genomics-3.0.0` (FHIR R4 Genomics Reporting IG 3.0.0) or `hl7-v2-oru-r01` (HL7 v2 `ORU^R01`).
- **Status:** `ready` or `held`, with coded `holdReasons[]`. A held result is never guessed at: every failure mode returns a held result with coded reasons. The 19 hold codes are listed in [`packages/fhir-utils/src/terminology.ts`](../packages/fhir-utils/src/terminology.ts) (`HOLD_REASON_CODES`): `malformed-payload`, `payload-too-large`, `missing-provenance`, `unsupported-report-status`, `unrecognized-loinc-code`, `unrecognized-gene`, `missing-gene-identifier`, `conflicting-target-calls`, `missing-assay-limitations`, `ambiguous-or-unresolved-call`, `unsupported-hl7-message-type`, `missing-required-segment`, `unallowlisted-obx-code`, `invalid-diplotype-format`, `no-pgx-findings`, `assay-manifest-mismatch`, `assay-manifest-tampered`, `assay-tier1-locus-dropout`, `assay-structural-hybrid-unresolvable`.
- **Provenance (every result carries it):** raw payload SHA-256 and byte count, source report id, placer and filler order numbers, laboratory id, issued and received timestamps, report status, plus `fhirProfile` (FHIR) or `hl7MessageControlId` and `hl7Version` (HL7).
- **Findings:** one entry per gene. Each finding carries the gene (allowlisted only, see below), HGNC id, LOINC code, status (`final`, `amended`, `corrected`, `preliminary`, `cancelled`, `entered-in-error`, `unknown`), analytical state (`resolved`, `no-call`, `ambiguous`, `not-tested`), the reported call, the laboratory phenotype, the laboratory activity score, copy number, limitations, and the source observation reference.
- **Reported calls:** `diplotype` (with `originalText` and value, plus copy number), `allele`, `variant` (HGVS), `copy-number`, or `unresolved` (with candidate list). `originalText` is always preserved verbatim from the laboratory payload so a reviewer can audit the exact source text.
- **Assay:** method, reference assembly (GRCh), nomenclature version (PharmVar), and limitations.
- **Audit attachments:** PDF only — SHA-256 and size. Attached PDFs are hashed, never parsed for genotypes.
- **Safety fields on every result:** `synthetic: true`, `clinicalUse: "not-approved"`, `actionable: false`.
- **Size limits:** 2 MiB per payload (`MAX_INGESTION_BYTES`), 4,000 characters per note and 100 notes. A report with a value too long to store is held with `malformed-payload` and the name of the field, and none of its results are stored.

**Version 1.1** (`pgx-ingestion-1.1`) adds assay-manifest binding: `manifestId` + `manifestSha256`, `referenceCertainty` (`confirmed-reference`, `assumed-reference-not-assayed`, `confirmed-variant`, `confirmed-variant-unphased-cnv`, `no-call`), CNV region counts (intron 2/6, exon 9), hybrid-detection flags, and residual risk (biogeographical group, missed actionable allele frequency, risk band, top missed alleles).

**Allowlisted genes (18 Tier-1 CPIC/FDA genes, with HGNC ids):** CYP2C19 (HGNC:2621), CYP2D6 (HGNC:2625), CYP2C9 (HGNC:2623), CYP3A5 (HGNC:2638), CYP4F2 (HGNC:2645), SLCO1B1 (HGNC:10959), VKORC1 (HGNC:23663), TPMT (HGNC:12014), NUDT15 (HGNC:23063), DPYD (HGNC:3012), UGT1A1 (HGNC:12530), HLA-A (HGNC:4931), HLA-B (HGNC:4932), G6PD (HGNC:4057), IFNL3 (HGNC:18365), MT-RNR1 (HGNC:7470), RYR1 (HGNC:10483), CACNA1S (HGNC:1397). Anything outside the allowlist holds.

**Allowlisted LOINC codes (7 observation codes, plus the report code), by their published names:** `51969-4` (Genetic analysis report), `81247-9` (Master HL7 genetic variant reporting panel), `84413-4` (Genotype display name; star-allele diplotypes go here), `48018-6` (Gene studied [ID]), `53040-2` (Genetic variation's effect on drug metabolism; the metabolizer phenotype), `81290-9` (Genomic DNA change (gHGVS)), `82155-3` (Genomic structural variant copy number), `81304-8` (Variant analysis method [Type]). Anything else holds. Until 2026-12-18 this list gave `81263-6`, `81252-9`, `82309-6`, `82122-3` and `53037-8` meanings LOINC does not; a message that uses one of them now holds.

## Per-channel expectations

### FHIR R4 Genomics Reporting IG 3.0.0 (results; the EHR-native channel)

Parser: `parseFhirPgxDiagnosticReport` in [`packages/fhir-utils/src/fhir/result-parser.ts`](../packages/fhir-utils/src/fhir/result-parser.ts) (see [spec 055](../specs/055-fhir-hl7-pgx-adapters/spec.md)). Send a FHIR R4 Genomics Reporting IG 3.0.0 `Bundle` or `DiagnosticReport`.

- The report carries LOINC `51969-4`, status `final`, `amended`, or `corrected`, and an id, issued timestamp, and subject.
- The `81247-9` master panel expands via `hasMember` into discrete observations.
- Every gene result, and the panel above it, must itself be `final`, `amended`, or `corrected`. Any other status, or none, holds the message, even when the report is final.
- Genes resolve only through the HGNC allowlist (`48018-6`); diplotypes parse through the discrete genotype call parser.
- Conflicting calls for the same gene hold the result. So do two different genes, genotypes, phenotypes or copy numbers inside one result; a value sent twice is fine.
- A copy number must be one exact count from 0 to 20 (`valueInteger`, or `valueQuantity` without a comparator). `>=3` or `2.6` holds. It must also match the copies in the genotype (`*1/*2x2` is 3), except with `*5` or joined alleles (`+`), where the text does not give the total.
- One payload is one report, for one patient and one order. A second `DiagnosticReport`, a second order, or an observation, panel or document whose `subject` is another patient holds. So does a listed result with no reference.
- A gene name sent in words (the HGNC display, or in front of the genotype or phenotype) must match the gene id. Notes that name two genome versions hold.
- Every component needs a LOINC code; one with only a laboratory's own code holds.
- Assay-limitation notes are required; a report with none holds.
- Every `Observation` in the payload must be listed, in `DiagnosticReport.result` or as a member of the panel. One that is not listed holds the report.
- The PharmVar version is read from the notes of the report and of its results. Two different versions hold.
- Send one `81304-8` result that describes the whole assay. Two that differ hold. Without it, the method named by the results is used, and results that name different methods hold.
- PDFs attached via `presentedForm` or `DocumentReference` become hash-only audit attachments. A PDF sent only as a link, or with no content, holds.

### HL7 v2 `ORU^R01` (results; the first channel for a lab with an interface engine)

Parser: `parseHl7OruR01` in [`packages/fhir-utils/src/hl7v2/result-parser.ts`](../packages/fhir-utils/src/hl7v2/result-parser.ts) (see [spec 055](../specs/055-fhir-hl7-pgx-adapters/spec.md)). Send `ORU^R01` v2.5.1 with `^~\&` encoding.

- MSH, PID-3 patient identifier, and an OBR with a placer or filler order number are required; OBR-25 status must be `F`, `C`, or `A`.
- OBX-11 of every gene result segment must also be `F`, `C`, or `A`; any other value holds the message. If OBX-11 is empty, the OBR-25 status applies.
- Discrete LOINC-coded OBX segments group by OBX-4 Sub-ID; gene, diplotype, phenotype, copy number, and variant read the same way as the FHIR parser.
- The rules for conflicting values, gene names, genome and PharmVar versions, and copy numbers are the same as for FHIR.
- Each result is stored with the code its value was sent under: genotype, variant or copy number.
- One message is one patient and one order. Two patients (PID-3), or two messages joined together, hold and store no result. Two orders (a different OBR-2 or OBR-3) hold.
- A method segment (`81304-8`) also needs a released OBX-11 status. Two that state different methods hold.
- A report time is required: OBR-22, or else MSH-7 or OBR-7. A message with none holds.
- `OBX-2=ED` base64 PDFs become hash-only audit attachments. One with no readable content holds.
- The same fail-closed hold behaviour as FHIR: unmapped segments hold, nothing is guessed.

**Channel order (founder decision, 2026-12-13):** HL7 first for results — laboratories send `ORU^R01` over MLLP through interface engines today, so it is the shortest path to a live first partner. FHIR first for orders — the outbound FHIR order bundle is already built and is the modern path. Both channels speak the same canonical contract, so the order can flip for an EHR-native first partner without changing anything downstream of the parsers.

### Orders (both channels)

Outbound ordering is deterministic and pure (no network, no database, no randomness): `buildFhirPgxOrderBundle` (FHIR R4 `Bundle`, type `transaction`, with ServiceRequest, Task, Specimen, Patient, Practitioner) and `buildHl7OmlO21` (`OML^O21` with MSH/PID/ORC/OBR/NTE/SPM). See [spec 055](../specs/055-fhir-hl7-pgx-adapters/spec.md).

## Order and ingest flow

Implementation: [`apps/backend/src/lab-orders/`](../apps/backend/src/lab-orders/lab-orders.service.ts) ([spec 057](../specs/057-pgx-lab-orders-ingestion/spec.md)). All routes are clinician-authenticated today; there is no per-partner machine credential yet (a later slice).

### Create an order — `POST /lab-orders` (clinician)

Fields: `patientId`, `channel` (`fhir-r4` or `hl7-v2`), `orderingOrganization`, `panelCode`, `panelDisplay`, `targetGenes` (1–30, unique, from the 18-gene allowlist), `specimenType` (`buccal-swab`, `whole-blood`, `saliva`, `dna`), `priority` (`routine`, `urgent`, `stat`; default `routine`), `tatTier` (`standard-5d` 120h, `expedited-48h` 48h, `rapid-24h` 24h; default `expedited-48h`), `consentRecordId` (required), `assayManifestId` (optional — pins the expected assay manifest), `practitionerNpi` (optional, 10 digits), `callbackEndpointId` (optional), `orderNumber` (optional — generated when omitted).

Returns the order with its SLA target (hours) and the outbound payload: the FHIR bundle or HL7 message plus its SHA-256. The outbound payload hash is stored with the order.

### Submit a result — `POST /lab-orders/ingest/fhir` and `POST /lab-orders/ingest/hl7` (clinician)

- FHIR body: `{ payload }` where `payload` is the bundle object or its JSON string.
- HL7 body: `{ message }` where `message` is the raw `ORU^R01` text.
- Both accept optional assay binding: `assayManifest`, `biogeographicalGroup`, `failedLociByGene`, `cnvRegionCountsByGene` (see [Assay manifests](#assay-manifests) below).

What Telesphoros does with a submission, in order:

1. Parses it with the channel parser above, with `synthetic: true` hardcoded.
2. Correlates `placerOrderNumber` within the caller's tenant. **An unlinked result is rejected before anything is written** (409 `unlinked-lab-order`): clinical reports never accept unmatched lab results.
3. Compares the patient with the order's. **The laboratory must return the patient id sent in the order**, in PID-3 or as the FHIR `subject` (`Patient/<id>`, or an identifier with that value). Another patient holds with `malformed-payload`, and the receipt keeps none of that patient's data.
4. Binds the assay manifest when one is supplied. If the order pins an `assayManifestId` and the received manifest differs, the result is held with `assay-manifest-mismatch`.
5. Compares the result with what the order already has:
   - **The same file sent again** gets its original receipt. Nothing new is stored.
   - **A correction** (`corrected` or `amended`; OBR-25 `C` or `A`) is accepted when its report time is not earlier than the result it replaces.
   - **A different result that is not marked as a correction, or an older one, is held** with `unsupported-report-status`. So is a correction whose report time cannot be compared, such as a local HL7 time against a FHIR time with an offset. Send report times with an offset.
   - **A result for a cancelled or failed order is held**, and the order stays as it was.
6. Stores an immutable receipt in `pgx_ingestion_receipts` (append-only, forced tenant RLS, no update/delete/truncate).
7. **Only when the canonical status is `ready`** does the order advance to `resulted` and a structured report shell get linked. A `held` result leaves the order where it was, visible on the receipt with its verbatim hold reasons. The time of the first result is kept, and a result that came after its target stays `breached`.

### The receipt (what comes back)

`id`, `orderId`, `channel`, `status` (`ready` or `held`), `rawPayloadSha256`, `rawPayloadBytes`, `sourceReportId`, `placerOrderNumber`, `fillerOrderNumber`, `holdReasons[]` (verbatim, with code, message, and path), the full `canonicalResult`, `auditAttachments[]`, `receivedAt`. List orders with `GET /lab-orders` and read one order with its receipts at `GET /lab-orders/:id` (clinician, reviewer).

### What happens after ingest (current state)

Today, an ingested `ready` result ends at the receipt: the order is `resulted`, the structured report shell is linked, and the findings are visible on the order's receipt card. The result also waits in the review queue until someone enters it as a structured report. A correction or a held result that arrives after that waits there too, until a later report of the same laboratory series is entered. Findings do **not** yet flow automatically into the finding-review queue or the structured assessment — that receipt-to-revision handoff is the next build, after this guide. Nothing in this guide promises it. Until it lands, findings reach review and evaluation through the existing structured-record flow.

## Assay manifests

The assay manifest is the document that says what the laboratory actually tested — exact alleles, variants, regions, structural classes, assembly and transcripts, strand conventions, nomenclature versions, and exclusions. Schema and binding: [`packages/fhir-utils/src/assay-coverage-manifest.ts`](../packages/fhir-utils/src/assay-coverage-manifest.ts). Manifests live in the `assay_manifests` catalog (migration `0080`), never in git; the manifest content is partner-supplied.

- An order may pin an `assayManifestId`. A received manifest that differs from the pin holds the result with `assay-manifest-mismatch`.
- A tampered manifest (hash mismatch against the signed manifest) holds the result.
- A manifest-bound result (v1.1) carries `manifestId`, `manifestSha256`, per-finding `referenceCertainty`, CNV region counts, hybrid-detection flags, and residual risk into the canonical result.
- Manifest registration and approval (partner submits → review → approved and pinned per partner, versioned, immutable once approved) is a later slice, not built yet. Until it exists, manifests are supplied with the ingest call itself.

## Conformance pack

Run these fixtures through the parsers (or through `POST /lab-orders/ingest/fhir|hl7` against a synthetic order) and compare against the expected outcomes below. The expected outcomes are the ones the repository's own tests assert in [`packages/fhir-utils/test/fhir-adapters.test.ts`](../packages/fhir-utils/test/fhir-adapters.test.ts) and [`packages/fhir-utils/test/hl7v2-adapters.test.ts`](../packages/fhir-utils/test/hl7v2-adapters.test.ts).

### Synthetic fixtures

Source: [`packages/fhir-utils/test/fixtures/synthetic-fixtures.ts`](../packages/fhir-utils/test/fixtures/synthetic-fixtures.ts). One synthetic order (`syn-ord-2026-12-01-0001`, panel `TEL-PGX-CORE-18`, CYP2C19/CYP2D6/SLCO1B1/VKORC1, buccal swab, urgent, expedited-48h) with a matching FHIR result bundle and HL7 `ORU^R01` message for the same patient and order.

| Fixture | Expected outcome |
| --- | --- |
| `makeSyntheticFhirResultBundle()` (FHIR Genomics bundle, `syn-dr-001`) | `ready`, no hold reasons. 3 findings: CYP2C19 `*1/*2` Intermediate Metabolizer; CYP2D6 `*1/*2x2` copy number 3 Ultrarapid Metabolizer; SLCO1B1 `*1/*5` Decreased Function. 1 PDF audit attachment (`syn-pgx-report.pdf`). |
| `makeSyntheticHl7OruR01()` (HL7 v2.5.1 `ORU^R01`, control id `MSG-SYN-0001`) | `ready`, no hold reasons. 2 findings: CYP2C19 `*1/*2` Intermediate Metabolizer; CYP2D6 `*1/*2x2` copy number 3 Ultrarapid Metabolizer. 1 PDF audit attachment (Synthetic PDF Report). |

### Negative fixtures (each must hold, with the exact code)

| Change to the fixture | Expected hold code |
| --- | --- |
| FHIR report status `preliminary` (or HL7 OBR-25 `P`) | `unsupported-report-status` |
| FHIR observation status `entered-in-error` (or HL7 OBX-11 `X`) inside a final report | `unsupported-report-status` |
| FHIR observation LOINC `99999-9` (or HL7 OBX code `99999-9`) | `unrecognized-loinc-code` (FHIR) / `unallowlisted-obx-code` (HL7) |
| FHIR gene `HGNC:999999` | `unrecognized-gene` |
| Conflicting diplotype for the same gene (FHIR or HL7) | `conflicting-target-calls` |
| Two different genes, phenotypes or copy numbers in one result, or a copy number that differs from the genotype's | `conflicting-target-calls` |
| Two patients, two reports, two orders, or two joined messages in one payload | `malformed-payload` |
| A gene name that differs from the gene id, or two genome versions | `conflicting-target-calls` |
| Two PharmVar versions, or two assay methods | `conflicting-target-calls` |
| A FHIR observation that the report does not list | `malformed-payload` |
| A PDF sent only as a link (FHIR), or with no readable content | `malformed-payload` |
| A note over 4,000 characters, or more than 100 notes | `malformed-payload` |
| A withdrawn assay method | `unsupported-report-status` |
| Copy number `>=3`, `3+` or `2.6` | `ambiguous-or-unresolved-call` |
| FHIR component without a LOINC code | `unrecognized-loinc-code` |
| HL7 message with no report time | `missing-provenance` |
| Ambiguous diplotype (`*1/*2 or *1/*3`) | `ambiguous-or-unresolved-call` |
| Assay-limitation notes removed | `missing-assay-limitations` |
| Malformed payload (FHIR) / empty message (HL7) | `malformed-payload` |
| Payload over the size limit | `payload-too-large` |
| HL7 message type other than `ORU^R01` | `unsupported-hl7-message-type` |
| HL7 message missing PID | `missing-required-segment` |

### GeT-RM concordance gate

Source: [`packages/fhir-utils/src/partner-concordance.ts`](../packages/fhir-utils/src/partner-concordance.ts), fixture pack [`packages/fhir-utils/test/fixtures/getrm-synthetic-concordance-pack.json`](../packages/fhir-utils/test/fixtures/getrm-synthetic-concordance-pack.json). `evaluateGetRmConcordance` is a pure, deterministic evaluator for partner adapters (Thermo Fisher AlleleTyper/CopyCaller, Illumina DRAGEN/Cyrius, AgenaBio, other) against Coriell GeT-RM reference cases (consensus diplotype, acceptable equivalents, expected copy number, structural-hybrid tag, AMP tier).

Per-case outcomes: `exact-match`, `candidate-set-match`, `false-negative-assumed-ref`, `structural-hybrid-miss`, `no-call`, `discordant`.

**The readiness gate is `FAIL` if any case is discordant, silently produces an assumed `*1/*1` false negative on a variant reference line, or misses a CYP2D6 structural hybrid.** A partner must pass this gate before any real report flows.

## Procurement evidence (what to ask a laboratory for)

Do not copy the checklist here — there is one source of truth: [specs/032-pgx-report-service/laboratory-requirements.md](../specs/032-pgx-report-service/laboratory-requirements.md). It asks for, per laboratory: identity and accreditation, validated intended uses and specimen types, collection/transport/failure procedures, an immutable assay manifest, analytical validation by variant class with denominators and confidence intervals, phase/copy-number/ambiguity policy with reflex paths, external quality assessment, change control and amendment notification, a structured package plus a matching selectable-text PDF, synthetic conformance specimens for final/amended/cancelled/partial/no-call reports, and partner authenticity and signature/trust arrangements — plus target-specific disclosures (CYP2D6 hybrids, CYP2C9 *2/*3/*5/*6/*8/*11, DPYD seven 2024 AMP Tier 1 targets, TPMT/NUDT15 phase ambiguity, HLA-A*31:01 / HLA-B*15:02/*57:01/*58:01, G6PD enzyme activity, and others). "A procurement response or a matching PDF/JSON hash is not clinical sign-off."

## Boundaries (what is not built yet)

- **Synthetic-only.** Everything above runs with `synthetic: true`, `clinicalUse: "not-approved"`, `actionable: false`. No real patient data, no live dispatch. Before any real report flows, all of these must hold: a production environment exists (today there is none; staging is synthetic-only); a BAA is executed with the lab partner; a signed knowledge release is loaded; the partner's concordance gate is PASS; the partner's assay manifest is registered and approved; the partner's transport is allowlisted and its credential issued; the ledger verifier is running and the append-only tables are in force; ADR 0002 is signed (done, 2026-12-13).
- **No live transport yet.** Results reach ingest today as a clinician-submitted API body. The MLLP receiver (HL7) and webhook receiver (FHIR) are contracts and stubs in later slices, not live listeners. No live external lab dispatch exists.
- **No per-partner identity yet.** Ingest is clinician-authenticated. Partner records, machine credentials, per-partner enablement, and revocation are a later slice.
- **No PDF reader engine.** The PDF report-reader engine is not in the public repository, and it is not being rebuilt: ADR 0002 says PDF extraction is not the scaling path. PDFs travel as hash-only audit attachments. See [Lab-report pipeline](lab-report-reader.md).
- **CDS Hooks is a pilot, not a production service.** The CDS Hooks code lives in the `tests/smart-pilot` harness only. It is not a production FHIR server, CDS service, clinical recommendation, or EHR writeback.
- **No VCF / gVCF ingestion.** Deferred by ADR 0002.
- **No model inference on reports.** Nothing in intake uses a language model; extraction stays deterministic and fail-closed, and a human verifies against the source file.
- **The receipt-to-review handoff is the next build.** An ingested result does not yet enter the finding-review queue or the structured assessment automatically (see [What happens after ingest](#what-happens-after-ingest-current-state)).

## Sources

- ADR 0002: [adr/0002-structured-pgx-report-ingestion.md](adr/0002-structured-pgx-report-ingestion.md)
- Adapters and contract: [spec 055](../specs/055-fhir-hl7-pgx-adapters/spec.md), [spec 057](../specs/057-pgx-lab-orders-ingestion/spec.md), [spec 058](../specs/058-lab-orders-ingestion-ui/spec.md)
- Report-and-assessment service design: [spec 032](../specs/032-pgx-report-service/spec.md)
- Lab-report pipeline: [lab-report-reader.md](lab-report-reader.md)
