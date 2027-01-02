import type { Role } from '@telesphoros/shared-types';
import { CLINICAL_READ_ROLES } from '@/auth/roles';

// The tab rail depends on available chart space, including when the sidebar is resized.
export const PATIENT_RAIL_MIN_WIDTH = 928;

/** The patient page's tabs (specs/066 section 5.1), in the order shown. */
export const PATIENT_TABS = ['medications', 'genes', 'lab', 'history'] as const;
export type PatientTab = (typeof PATIENT_TABS)[number];

/**
 * Every section a link may name, and the tab that holds it now. Links from Home, the reports, the timeline and older bookmarks name a section, not
 * a tab, so they keep working. `focus` is the element that takes focus where that is not the section itself.
 */
export const SECTION_LINKS: Readonly<Record<string, { tab: PatientTab; focus?: string }>> = {
  'genomic-profile-heading': { tab: 'medications' },
  'genomic-check-heading': { tab: 'medications' },
  'medications-heading': { tab: 'medications' },
  'patient-lab-orders-heading': { tab: 'lab' },
  'timeline-heading': { tab: 'history' },
  'patient-results': { tab: 'history' },
  followups: { tab: 'history', focus: 'followups-heading' },
  'treatment-episodes': { tab: 'history', focus: 'treatment-episodes-heading' },
  'demographics-heading': { tab: 'history' },
};

/** The tabs these roles may open. Each section keeps the roles it had before there were tabs. */
export function tabsFor(roles: readonly Role[]): PatientTab[] {
  const clinical = roles.some((role) => CLINICAL_READ_ROLES.includes(role));
  return PATIENT_TABS.filter((tab) => (tab === 'genes' ? clinical : tab === 'lab' ? roles.includes('clinician') : true));
}

interface PatientTarget {
  tab: PatientTab;
  /** The element to bring into view and focus, when the address named one. Null when a tab was simply chosen. */
  section: string | null;
}

/**
 * Which tab an address opens. A section in the hash comes first, then a chosen tab (`?tab=`), then a result or a follow-up a link named. A tab
 * someone chose therefore stays chosen while `?result=` or `?followup=` is still in the address, which is what keeps an open form in place. An
 * unknown value, or a tab these roles may not open, opens Medications.
 */
export function patientTarget({ search, hash }: { search: string; hash: string }, allowed: readonly PatientTab[]): PatientTarget {
  const params = new URLSearchParams(search);
  const named = hash.slice(1);
  const link = Object.hasOwn(SECTION_LINKS, named) ? SECTION_LINKS[named] : undefined;
  if (link) {
    if (!allowed.includes(link.tab)) return { tab: 'medications', section: null };
    // An incoming named follow-up focuses itself on load. The in-chart shortcut must also refocus a previously mounted entry.
    return { tab: link.tab, section: named === 'followups' && params.has('followup') && !params.has('tab') ? null : (link.focus ?? named) };
  }
  if (params.has('tab')) {
    const chosen = PATIENT_TABS.find((tab) => tab === params.get('tab'));
    return { tab: chosen && allowed.includes(chosen) ? chosen : 'medications', section: null };
  }
  if (params.has('followup')) return { tab: 'history', section: null };
  if (params.has('result')) return { tab: 'history', section: 'patient-results' };
  return { tab: 'medications', section: null };
}

/** The address's query with a tab chosen. Everything else in it stays, so a form the address holds open is not closed by changing tab. */
export function withTab(search: string, tab: PatientTab): string {
  const params = new URLSearchParams(search);
  params.set('tab', tab);
  return `?${params.toString()}`;
}
