/**
 * The founder's clinical-hold switch (audit CLIN-13; docs/ai-safety-and-hallucination-controls.md), read here and nowhere else:
 * `.github/ci/clinical-hold.test.mjs` names this file as its one reader. Only the exact text `true` lifts the hold; anything else, absent
 * included, holds. The founder decided on 2026-12-01 that the hold governs Help's model too (spec 053 C4b): the backend builds the Bedrock
 * port only when HELP_MODEL=enabled and the hold is lifted, and Help's route answers 503 HELP_MODEL_OFF otherwise. The switch alone never
 * opens anything.
 */
export const CLINICAL_HOLD_SWITCH = 'PGX_CLINICAL_HOLD_LIFTED';

export function clinicalHoldLifted(source: Readonly<Record<string, string | undefined>>): boolean {
  return source[CLINICAL_HOLD_SWITCH] === 'true';
}
