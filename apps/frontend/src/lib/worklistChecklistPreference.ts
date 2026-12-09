import { preferenceStorage } from '@/lib/storageConsent';

/**
 * Whether the first-patient checklist on the worklist is dismissed. Only this one word is stored, in this browser: it is a layout
 * convenience, not data. Browser storage can be missing or blocked; the checklist then shows again on the next visit.
 */
const STORAGE_KEY = 'telesphoros.worklist-checklist';

export function readWorklistChecklistDismissed(): boolean {
  try {
    return preferenceStorage.read(STORAGE_KEY) === 'dismissed';
  } catch {
    return false;
  }
}

export function writeWorklistChecklistDismissed(dismissed: boolean): void {
  try {
    preferenceStorage.write(STORAGE_KEY, dismissed ? 'dismissed' : null);
  } catch {
    // Not kept: the choice still applies until the page is reloaded.
  }
}
