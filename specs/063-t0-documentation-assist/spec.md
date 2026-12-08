# Spec 063 — Tier-0 (T0) Grounded Clinical Documentation Assist

Status: Draft specification (not implemented; gated on AWS BAA execution, `ai-service` grounding harness, and two-pharmacist clinical sign-off)
Date: 2026-11-30

## 1. Purpose

Pharmacist-led pharmacogenomics (PGx) consults and point-of-care prescriber reviews produce repetitive documentation work:
1. Summarizing verified gene phenotypes, CPIC recommendation text, and phenoconversion notices into an EHR/chart consult note.
2. Preparing plain-language patient counseling handouts explaining what was tested and why a pharmacist or prescriber is reviewing a medication.

UI Slice 4 ships deterministic, zero-LLM accelerators (*Copy verified PGx basis* on `GenomicCheckRow` and *Insert verified PGx basis* on `DecisionForm`) that work immediately without a model. This specification defines the architecture, hard safety boundaries, evaluation criteria, and release gates for **future Tier-0 (T0) LLM-assisted documentation helpers** inside `apps/ai-service`.

## 2. Hard Safety Boundaries (Non-Negotiable)

1. **Zero clinical inference or decision making.** T0 documentation helpers are strictly downstream of the deterministic CPIC/phenotype/hold engine. They **never** compute phenotypes, select drugs, suggest doses, lift a clinical hold, or contradict a verified evaluation artifact.
2. **Verbatim grounding & provenance.** Every clinical claim in a generated draft must trace directly to a structured, verified field supplied in the request payload (resolved gene value, quoted CPIC recommendation, citation, fixed hold reason, or FDA modifier notice). Uncited clinical statements fail the grounding verifier and fall back to the deterministic template (`pgxBasisText.ts`).
3. **Hold preservation.** When an evaluation result is `held` (or has conflicting reports, stale knowledge, or awaiting-link-review reports), the helper must preserve the hold status verbatim and refuse to draft actionable dosing language.
4. **No reassuring language.** Output must never contain reassuring phrases (`"safe"`, `"no interaction"`, `"not affected"`, `"all clear"`, `"OK"`, `"normal response"`, `"no issues"`) except the fixed negation `"This does not mean it is safe."`
5. **Explicit human review & save.** Generated drafts are placed only into an editable text buffer or preview; the system never auto-saves a note, decision, or patient handout. Every draft carries a clear `"AI-assisted draft — review before saving. Not approved for clinical use."` banner.
6. **Zero PHI before BAA.** No real patient data may be sent to any model endpoint until an AWS BAA is executed and documented in `docs/ops/environments.md`. Even post-BAA, prompts send only the minimum structured PGx fields (synthetic/de-identified label, gene phenotypes, medication RxCUI/name, verified recommendation/citation) and zero direct patient identifiers (name, DOB, MRN, address).
7. **Tenant & role isolation.** Only callers with `clinician` or `reviewer` roles on the patient's tenant may invoke T0 documentation helpers; `reader` and `admin` roles receive `403`.

## 3. Proposed T0 Surface & Fallback Architecture

- **Endpoint boundary (`apps/ai-service`):**
  - `POST /v1/documentation/draft-consult-note` (structured verified evaluation slice → structured consult note draft + per-sentence source field tags).
  - `POST /v1/documentation/draft-counseling-summary` (structured verified evaluation slice + target reading level + `en` | `es` → plain-language counseling draft, with Spanish gated on founder/pharmacist clinical review per spec 050 R7/R8).
- **Deterministic verifier & fallback:**
  - Before returning any model output, a deterministic post-check verifies:
    1. All drug names, gene names, phenotypes, and strength labels match the input payload.
    2. Zero forbidden reassuring regex matches.
    3. Every `held` result retains its hold notice.
    4. Response latency stays within budget (`<= 4s` p95); timeout or verifier failure falls back cleanly to the deterministic template (`formatCheckBasis` / `formatStoredResultBasis`) with an explicit notice (`"Generated with standard template."`).

## 4. Evaluation & Sign-Off Gates (Before Enabling Outside Dev)

1. **Offline synthetic eval suite (`apps/ai-service`):** >= 50 synthetic cases covering `review`, `held`, `no-recommendation`, `no-guideline-loaded`, phenoconversion notices, multi-report gene conflicts, stale knowledge, and prompt-injection payloads embedded in untrusted report notes. Required pass rate: **100%** on hold preservation, zero forbidden reassurance wording, and zero hallucinated drug/gene/dose claims.
2. **Audit logging:** Record draft generation metadata (tenant, actor, evaluationId, model version, verifier pass/fallback status) in the hash-chained ledger without storing PHI or raw prompt bodies.
3. **Founders & clinical sign-off:** Two named, dated pharmacist signers approving the prompt templates, fallback copy, and (if Spanish is enabled) Spanish clinical phrasing per `specs/050`.
4. **AWS BAA & environment update:** Executed AWS BAA recorded in `docs/ops/environments.md` before any real-patient deployment.
