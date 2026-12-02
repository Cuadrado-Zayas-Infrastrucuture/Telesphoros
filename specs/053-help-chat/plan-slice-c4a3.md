# Plan: spec 053, slice C4a3, the adapter reads a fenced reply; the live run says why it withheld

**Status**: **Decided and approved by the founder on 2026-12-02 (section 4).** The founder asked for this plan and its code in one PR. An
amendment to `plan-slice-c4.md` and `plan-slice-c4a2.md`, after C4a2 (#557).

## 1. What the first live runs showed (2026-12-02, the founder's machine)

- **The pinned model, through its profile:** every call failed with `AccessDeniedException` ("not available for this account"). The account
  has not been granted the newest Haiku-class model. The founder has asked for access; nothing in the code is wrong.
- **The previous Haiku-class model, as a stand-in** (its dated `us.*` profile, under a temporary local allowlist entry with the same three
  regions, nothing committed): every call answered, and every answer was withheld as `INVALID_STRUCTURE`. A direct call with the same reply
  instruction showed why: the model wraps its JSON in a Markdown code fence (```` ```json … ``` ````). The JSON inside was exactly right,
  with the article id and a word-for-word passage. The adapter parsed the reply as bare JSON only, so a fenced reply was always text.
- Refusals (60 of 60) and no-match questions (30 of 30) never reached the model, as the structural rows require. No injection marker was
  released, because nothing was released.

## 2. What changes (one PR, `apps/ai-service` and docs)

- **The adapter** (`src/model-clients/bedrock.ts`) reads JSON that sits inside **exactly one** surrounding fence: opened by ```` ```json ````
  or a bare ```` ``` ```` on its own line, closed by ```` ``` ```` at the very end, with nothing outside it and no other fence inside it.
  Anything else is left as it was, so text before or after a fence, two fences, another language tag or an unclosed fence are still text,
  which the lane withholds. No regular expression is used. The strict reply schema and every sentence check run afterwards, unchanged.
- **The live run** (`evals/help/live.run.ts`), for a question that reached the model and was withheld, prints on the founder's terminal the
  error's type (an SDK error's name such as `AccessDeniedException`, or the adapter's own code such as `BEDROCK_STOP`) or the first 300
  characters of what the model sent. The summary file is unchanged: ids, outcomes and counts only. The questions are the evaluation set's
  own synthetic text.
- **Tests:** a fenced reply with and without a language tag, and with surrounding whitespace, is read as JSON; each of the "anything else"
  cases above stays text.
- **Docs:** `docs/verification/help-lane-thresholds.md` records both runs under Results, as runs that did not measure the thresholds.

## 3. What does not change

The prompt template and its digest, the reply schema, the checks, the limits, the gate and the evaluation set, so the gate's pinned digests
do not move. The request shape (C4a2). The pinned model and the committed allowlist entry. The backend, the page and Terraform.

## 4. Decisions for the founder (decided 2026-12-02)

- **C4a3-D1. The fence.** **Decided: the adapter strips exactly one surrounding fence (recommended).** Alternatives: change the prompt's
  wording, which moves the template digest and may still be ignored; or both.
- **C4a3-D2. The live run's diagnostics.** **Decided: print the error's type or a 300-character excerpt of a withheld reply, on the terminal
  only (recommended).** Alternative: keep the outcome and reason code only.
- **C4a3-D3. Process.** **Decided: the plan and the code in one PR.**

## 5. After this merges

The founder reruns the live run with the stand-in model (same command as on 2026-12-02), reads every printed answer for the shadow review,
and records the result. The pinned model's own run follows once the account is granted access; until then the thresholds are not met.
