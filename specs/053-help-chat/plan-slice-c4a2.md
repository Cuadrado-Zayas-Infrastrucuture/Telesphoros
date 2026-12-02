# Plan: spec 053, slice C4a2, the adapter takes the chosen model

**Status**: **Decided by the founder on 2026-12-02 (section 5). Plan not yet approved.** Plan only: no code, test, Terraform or AWS change.
Read against `main` at `a75fd686`, after C4a (#536), C4b (#539) and C4c (#537). An amendment to `plan-slice-c4.md`, between C4a and C4d.

## 1. Why this slice exists

The founder ran check 1 of `plan-slice-c4.md` section 2 on 2026-12-02 (read-only, the staging identity, `us-east-2`). It showed:

- **Every Anthropic model in `us-east-2` is offered only through an inference profile** (`INFERENCE_PROFILE`), none on demand. So Help's model
  is called through a `us.*` geographic profile, which sends each request to `us-east-1`, `us-east-2` or `us-west-2`. FR-016 allows that only
  with the founder's allowlist entry for that exact profile; a `global.*` profile stays refused.
- **The newest Haiku-class model is offered through `us.anthropic.claude-haiku-5-5`,** with destinations `us-east-1`, `us-east-2` and
  `us-west-2`. Its predecessor is offered through a dated profile id.

C4-D1 chose the newest Haiku-class model. The adapter merged in C4a refuses it, for three reasons:

1. **The pinned-id rule.** `PINNED_MODEL_ID` (`apps/ai-service/src/outcome-v2.ts`) accepts only dated ids (`…-YYYYMMDD-vN:N`). The newer
   models have fixed ids with no date and no separate alias, so the route returns `MODEL_ID`.
2. **Temperature.** The adapter sends `temperature: 0`. This model rejects any sampling value other than the default.
3. **Thinking.** This model thinks by default, and thinking counts against the output budget (`maxOutputUnits`, 600) and the lane's
   deadline (15 seconds). An answer could spend the whole budget thinking and stop before any text, so the lane would always withhold it.

## 2. What changes (one PR, `apps/ai-service` and docs)

- **The pinned-id rule** accepts, besides today's dated ids, an undated Anthropic id of exactly this form: an optional geography, then
  `anthropic.claude-<family>-<major>-<minor>` (for example the profile above). Nothing looser: no other provider's undated id, and no `latest`
  word. The route's other rules do not change: `us-east-2` only, `global.*` refused, a profile only with its allowlist entry. The same rule is
  used by the clinical lane's receipt schema; the clinical lane still has no adapter, so nothing there can call a model.
- **The request** drops `temperature`, and gains one key, `additionalModelRequestFields`, whose value is exactly
  `{ "thinking": { "type": "disabled" } }`: a constant, never built from input. `CONVERSE_REQUEST_KEYS` becomes
  `additionalModelRequestFields`, `inferenceConfig`, `messages`, `modelId`, and the test that fails on any other key stays. Still no system
  prompt, no `toolConfig`, no guardrail field, one attempt, the abort at the deadline.
- **The reply** is read as before: only the text of a finished answer. A reasoning block, if one ever arrives, is ignored, and any stop
  reason other than `end_turn` (a refusal, a content filter, the token limit) is an error the lane turns into the curated answer.
- **The founder's allowlist entry** (FR-016), committed as data at `apps/ai-service/evals/help/profile-allowlist.json` for the live run
  (`HELP_LIVE_ALLOWLIST`), and quoted in `docs/ops/help-model-switch.md` for C4d's settings. A test parses it with `profileAllowlistSchema`
  and checks that the route accepts the profile with it and refuses it without it:
  ```json
  {
    "profileId": "us.anthropic.claude-haiku-5-5",
    "destinationRegions": ["us-east-1", "us-east-2", "us-west-2"],
    "organizationPolicy": { "us-east-1": "allowed", "us-east-2": "allowed", "us-west-2": "allowed" },
    "baaAndResidencyCover": true,
    "recordedOn": "2026-12-02"
  }
  ```
- **Tests:** the route accepts the undated profile only with the entry; `global.` with the same model refused; ids like
  `anthropic.claude-haiku` (no version), `anthropic.claude-haiku-latest`, another provider's undated id and an id with a path refused; the
  request has exactly the four keys and the thinking value; no `temperature` anywhere in the request. The help gate through the adapter
  (`runHelpGate({ via })`) passes unchanged. No limit changes, so the gate's pinned digests do not move.
- **Docs:** `help-model-switch.md` names the model, the profile and the entry; `help-lane-thresholds.md` is unchanged (the thresholds were
  decided before any run).

## 3. What C4d changes because of this

`plan-slice-c4.md` section 7's single permission becomes the profile's permission. A call through a geographic profile needs
`bedrock:InvokeModel` on the profile in `us-east-2` **and** on the model in each destination region, so C4d's policy has:
- the profile: `arn:aws:bedrock:us-east-2:<account>:inference-profile/<the pinned profile>` (since the re-pin under C4a2-D1,
  `us.anthropic.claude-haiku-4-5-20251001-v1:0`);
- the model in `us-east-1`, `us-east-2` and `us-west-2`, allowed only when the call comes through that profile (the
  `bedrock:InferenceProfileArn` condition), so the role cannot call the model directly in another region.

A condition on the requested region alone would refuse the routed calls, so section 7's "conditioned on the region" is replaced by the two
statements above. C4d still waits for check 2 (`scripts/staging/staging-status.sh`) and quotes its table.

## 4. Cost

Prices are read from the Bedrock console by the founder and written into `help-model-switch.md` (check 1 asks for them). For the order of
magnitude only: Anthropic's own list price for this model is $0.10 per million input tokens and $0.50 per million output tokens up to 100K
input tokens, and Bedrock's regional profiles cost about 10% more than its global ones. At C4-D2's caps (1,000 answers a month for the fleet)
the spend stays well under the $5 a month the C4 plan estimated. The model's tokenizer counts about 30% more tokens than the previous one; the
600-token output budget leaves room for six cited sentences, and the live run shows whether that holds.

## 5. Decisions for the founder

- **C4a2-D1. The model.** **Decided 2026-12-02: the newest Haiku-class model, `us.anthropic.claude-haiku-5-5` (recommended).**
  **Revised by the founder the same day: Claude Haiku 4.5, `us.anthropic.claude-haiku-4-5-20251001-v1:0`.** The account was not granted the
  newest model (`AccessDeniedException`), and Haiku 4.5 met the live run's thresholds with the founder's review
  (`docs/verification/help-lane-thresholds.md`, run 3). The committed entry names this profile, with the same three regions and answers; C4d's
  permission (section 3) is for this profile. The newest model can replace it later with a re-pin and its own live run.
  Alternative: the previous Haiku, which the merged adapter takes as it is, older and about ten times dearer per token at list price.
- **C4a2-D2. The allowlist entry.** **Decided 2026-12-02: all three destination regions are allowed by the organization's policies, and the
  BAA and the US-residency claim cover them.** Alternative: `us-east-2` only, which no Claude model on Bedrock fits today.
- **C4a2-D3. Thinking.** **Decided 2026-12-02: turned off with one fixed request field (recommended).** Alternatives: thinking on with a
  larger output budget (slower, dearer, and a re-pin of the limits); or effort `low` with thinking allowed (its Converse spelling is
  unverified).

## 6. Risks

- **Bedrock's Converse API may not pass the thinking field through for this model.** Then every live-run answer fails with an SDK error, the
  lane shows the curated answer, and the live run's release rate is 0%, below the 70% threshold. Nothing reaches a person. The fix would then
  be a new decision (thinking on with a larger budget, or InvokeModel), not a silent change.
- **An undated id could, in principle, be repointed by the provider.** Anthropic documents it as a fixed id with no alias. The receipt records
  the id on every answer, the live run is repeated before any change, and the gate's contract does not depend on the model.
- **A refusal** from the model's safety classifiers ends with a stop reason other than `end_turn`, so the curated answer shows. There is no
  server-side fallback on Bedrock, and none is needed: the curated answer is the fallback.

## 7. What does not change

The help lane, its checks, prompt, template, limits, gate and evaluation set; the backend's two switches (`HELP_MODEL` and the clinical
hold); the drawer; production, still refused. No model is called until C4d is applied and articles are signed.
