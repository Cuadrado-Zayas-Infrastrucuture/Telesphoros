# Spec 060 — Deterministic Prescriber SBAR Consult Summary & Printable Patient PGx Wallet Card

Status: Implemented in review
Date: 2026-12-02
References: [Spec 044 Genomic Profile](../044-genomic-profile-medication-check/spec.md), [Spec 045 Phenoconversion Notice](../045-phenoconversion-notice/spec.md)

## 1. Purpose

Provides two zero-hallucination, client-side deterministic exports directly from the verified `GenomicProfileDto` on `PatientPage`:

1. **Prescriber SBAR Consult Summary (`formatSbarConsultSummary`):** Paste-ready EHR consult note organized into Situation, Background (verified gene basis), Assessment (active medications ordered with `Guidance to review` and `Held` first, verbatim CPIC wording, citations, `knowledgeChanged` notices, and active FDA strong/moderate modifier notices), and Next Steps.
2. **Printable Patient PGx Wallet Card (`PatientPgxWalletCard` & `formatPatientWalletText`):** Plain-language, print-friendly summary of tested genes on file, medications to discuss with a prescriber or pharmacist, explicit clinician-review notices for held/conflicting results, and one-click copy/print controls.

## 2. Non-Negotiable Safety Boundaries

1. **100% deterministic (zero LLM):** Quotes only verified fields from `GenomicProfileDto`; never rewords CPIC guidance, never computes unapproved phenotypes, and never assumes untested genes are normal.
2. **Fail-closed holds & conflicts preserved:** Held medications, conflicting gene reports, awaiting-link-review counts, capped-report notices, and unloaded modifier-list disclosures are always included verbatim.
3. **Zero reassurance wording:** Never uses `"safe"`, `"all clear"`, `"no interaction"`, `"not affected"`, `"normal response"`, `"OK"`, `"preferred"`, or `"best"` (except the canonical `"This does not mean it is safe."` disclaimer).
4. **Read-only & zero PHI in URLs:** Available to any role authorized to read the genomic profile; performs zero writes and encodes zero patient data into URLs.
5. **Draft English copy only:** All fixed wording lives in `apps/frontend/src/lib/pgxExportWords.ts` awaiting founder G3 review and founder-authored Spanish.
