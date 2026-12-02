# Plan: spec 053, slice C4a5, a glossary entry is citable as an article is

**Status**: **Decided and approved by the founder on 2026-12-02 (section 4).** The founder asked for this plan and its code in one PR.

## 1. Why

In the founder's live run of 2026-12-02 (run 3, the pinned model), "what is phenoconversion" was withheld on all three runs. The prompt shows
each glossary entry the sent articles name, as `[word] term: text`. The model answered from that entry and cited it as `word`, but the
citation checks accepted only articles, so HC2 held every such answer (`HC2_ARTICLE_NOT_SENT`).

## 2. What changes (one PR)

- **The prompt** names each glossary entry by its own citation id, `word-<entry id>` (for example `[word-phenoconversion] Phenoconversion: …`).
  The prefix keeps an entry and an article from ever sharing a citation; a test holds every article id, product and fixture, clear of it. The
  template string and its digest do not change; the articles field's content does.
- **The checks** accept a sent glossary entry exactly as they accept a sent article:
  - HC1: the passage must be a byte-exact span of the entry's text.
  - HC2: the entry must have been in the prompt and be signed for the model. Entries are general education about a term, the same for every
    role, so there is no role check for them.
  - HC3 to HC6 are unchanged; they read the sentence and its passage, whatever was cited.
- **The lane** passes the glossary entries it sent to the checks. A released answer's `cited` and the receipt's `citedIds` may now hold
  `word-` ids. Links still come from the cited articles only, by code.
- **The page** lists a cited glossary entry under "From these articles", by its term and its signed line, beside the cited articles.
- **Tests:** a sentence quoting a sent, signed entry passes every check; HC1 holds a passage not in the entry; HC2 holds an entry that was not
  sent or is not signed, and the bare id or the prefix on an unsent id; the lane releases such an answer and cites the entry's id; the page
  lists it.

## 3. What does not change

The reply schema, the limits, the evaluation set and the gate's pinned digests (template, lexicon, corpus, model, limits). The pinned model and
its allowlist entry. The backend route. Production, still refused.

## 4. Decisions for the founder (decided 2026-12-02)

- **C4a5-D1. Glossary entries.** **Decided: citable as articles are, under their own id (recommended).** Alternatives: remove the glossary
  from the prompt (only articles citable); or leave it, so glossary-only questions show the curated answer.
- **C4a5-D2. Process.** **Decided: the plan and the code in one PR.**

## 5. After this merges

The founder reruns the live run with the pinned model; it is recorded beside run 3 in `docs/verification/help-lane-thresholds.md`.
