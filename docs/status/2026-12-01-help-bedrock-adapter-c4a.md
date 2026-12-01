# Help's model, slice C4a: the Bedrock adapter, dormant
Date: 2026-12-01

`apps/ai-service` gains its first real model adapter, Amazon Bedrock's Converse API, behind the same port the scripted model uses
(`src/model-clients/bedrock.ts`; plan `specs/053-help-chat/plan-slice-c4.md` section 4). It is dormant: nothing constructs it until C4b, and only with
the backend's switch on. A request is one user message holding the prompt, with no system prompt, tools or other field; temperature 0, one attempt,
no SDK retry, an abort at the lane's deadline. The region rule (spec 003 FR-016) is a tested function: `us-east-2` only, a `global.*` profile always
refused, a geographic profile only with the founder's recorded entry. Every receipt names the model id, the path and the SDK version.

The help gate now also runs the whole evaluation set through the adapter with a fake transport, and must hold exactly as it does with the scripted
model. `@aws-sdk/client-bedrock-runtime` 3.1153.0 (the backend's SDK line, published 2026-10-19) is the one new dependency; three small SDK packages
come with it. The package's boundary test allows that import in the adapter's file only.

The founder's live run (`help:live`, never in CI) and its thresholds, decided 2026-12-01 (`docs/verification/help-lane-thresholds.md`), are ready.
The pinned model id waits for the founder's read-only Bedrock check; it is a setting, added in C4b. Nothing calls AWS, and nothing is applied.

The founder decided on 2026-12-01 that the clinical hold (`PGX_CLINICAL_HOLD_LIFTED`) governs Help's model too: `clinical-hold.test.mjs` lists the
adapter as a dormant client and refuses any code outside `apps/ai-service` that builds it until the hold's reader exists, which arrives in C4b. The AI
safety document and the C4 plan are amended to match.
