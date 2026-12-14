# First-use review severity-2 copy/UX batch (F8–F10, F12 gloss, F13–F16)

Date: 2026-12-13

## Summary

Second slice of the clinician first-use journey review fixes: the severity-2 copy and small-UX findings, one PR. No clinical logic changed; the only new clinical-adjacent line is the held-row clinician line (F8), flagged in the PR body for founder review, and the drug-check coverage line (F13) reuses the existing Help sentence.

- **F8:** a held check row now says whose job the hold is — "A reviewer needs to act on this hold. You do not need to do anything." — under the reason and the (unchanged, pharmacist-approved) reviewer next step. There is no clinician notify/flag path in the product; the review surface is reviewer-role only.
- **F9:** the stored-results section opens by stating its relationship to the check above: "The stored results below are the records behind the medication check above."
- **F10:** the medication filter's "Other" bucket is split into the two outcome words it lumped — "The guideline gives no recommendation for this case" and "No guideline for this drug" — each with its own count, in the rows' own labels.
- **F12 (gloss only):** Technical details now opens with "Audit provenance for this result: identifiers for tracing where it came from, not guidance.", and the raw labels read "Knowledge set (the guidelines used)" and "Engine version (the software that made this result)". Glossary entries stay with the pharmacist sign-off packet.
- **F13:** under "Check a drug before prescribing", one line states the coverage and what a missing drug means, reusing the Help sentence: "No guideline for this drug means only that the loaded guidelines do not cover the drug. It does not mean genes do not matter for it."
- **F14:** when the modifier (phenoconversion) check is not loaded, "Medications that can change a gene's effect are not checked yet." renders with notice weight above the rows instead of as a grey sub-line. The loaded state keeps the quiet line. Not repeated per row: without the list, which rows it could have changed is unknown, and the banner sits directly above the rows.
- **F15:** the export button names its outputs — "Copy SBAR summary & patient wallet card" (beside "Patient summary for handover", no collision); the panel intro drops "Deterministic" and expands SBAR once (Situation, Background, Assessment, Recommendation). The SBAR's clinical next-steps text is untouched.
- **F16:** the first-patient checklist stays reachable after dismissal and once patients exist, via a "Get started" button on the worklist that reopens the four steps.

New strings live in the existing word tables for their screens (`PROFILE_WORDS`, `PGX_EXPORT_WORDS` — LS4, no Spanish rows yet; ResultsList/StoredResult/checklist strings stay inline English like their neighbours until their tables are extracted). No machine translation. CI is the verification (no local run).
