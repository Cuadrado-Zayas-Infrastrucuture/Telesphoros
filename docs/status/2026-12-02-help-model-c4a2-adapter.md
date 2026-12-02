# Help's model: the adapter takes the chosen model (C4a2)
Date: 2026-12-02

Implements `specs/053-help-chat/plan-slice-c4a2.md`. The pinned-id rule (`apps/ai-service/src/outcome-v2.ts`) now also accepts a fixed undated
model id listed by name in `FIXED_UNDATED_MODEL_IDS`, optionally behind a geography prefix; no pattern admits an unlisted undated id. This is
stricter than the plan's pattern, which would also have admitted undated forms of older models. The Bedrock adapter sends no sampling value and
one constant field, `additionalModelRequestFields: { thinking: { type: 'disabled' } }`; the request keys are still checked against a fixed
list. The founder's FR-016 entry for the chosen profile is committed as `apps/ai-service/evals/help/profile-allowlist.json` and tested both
ways. `docs/ops/help-model-switch.md` names the model, the profile and the entry. The help gate's digests do not change. Still dormant: no
environment sets the switches, every article is a draft, and the clinical hold is in place.
