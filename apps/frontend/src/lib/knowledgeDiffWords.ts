import type { KnowledgeDiffChange } from '@telesphoros/shared-types';

/**
 * Spec 061 Slice 2: Stale-guideline worklist & deterministic knowledge diff copy
 * (**draft wording, awaiting founder G3 review**; zero reassurance terms; zero machine-translated Spanish).
 */
export const KNOWLEDGE_DIFF_WORDS = {
  worklistHeading: 'Guidelines updated',
  worklistLoading: 'Loading guideline updates…',
  worklistOff: 'Guideline updates are not available in this environment.',
  worklistFailed: 'Guideline updates could not be loaded.',
  worklistRetry: 'Retry guideline updates',
  worklistEmpty: 'No current evaluations were made under earlier guidelines.',
  worklistRowDetail: 'Guidelines changed since this evaluation was recorded. Review before relying on it.',
  compareOpen: 'Compare with current guidelines',
  compareClose: 'Hide guideline comparison',
  regionLabel: 'Guideline comparison',
  loading: 'Comparing against current guidelines…',
  failed: 'Could not compare against current guidelines.',
  unavailable: 'Current guidelines are not loaded in this environment.',
  previewBanner: 'Preview only — not saved. Re-evaluate the report to record a new result. Not approved for clinical use.',
  noMaterialChange: 'No drug outcome or wording changed under the currently loaded guidelines.',
  beforeLabel: 'Recorded result',
  afterLabel: 'Under current guidelines',
  notInSet: 'Not in this guideline set',
  evaluatedWithLabel: 'Recorded knowledge:',
  loadedNowLabel: 'Loaded now:',
} as const;

export const KNOWLEDGE_DIFF_CHANGE_LABELS: Readonly<Record<KnowledgeDiffChange, string>> = {
  'outcome-changed': 'Outcome changed',
  'wording-changed': 'Wording changed',
  added: 'Added',
  removed: 'Removed',
  unchanged: 'Unchanged',
};
