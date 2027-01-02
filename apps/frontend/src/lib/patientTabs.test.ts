import { describe, expect, it } from 'vitest';
import { PATIENT_TABS, patientTarget, SECTION_LINKS, tabsFor, withTab } from './patientTabs';

const at = (address: string) => {
  const url = new URL(address, 'http://synthetic/patients/1');
  return { search: url.search, hash: url.hash };
};
const ALL = tabsFor(['clinician']);

// Specs/066 A4: every address another part of the app, or an older bookmark, uses to reach a section of the patient page.
const LINKS: ReadonlyArray<[address: string, tab: string, section: string | null]> = [
  ['', 'medications', null],
  ['#genomic-profile-heading', 'medications', 'genomic-profile-heading'],
  ['#genomic-check-heading', 'medications', 'genomic-check-heading'],
  ['#medications-heading', 'medications', 'medications-heading'],
  ['#patient-lab-orders-heading', 'lab', 'patient-lab-orders-heading'],
  ['#timeline-heading', 'history', 'timeline-heading'],
  ['#patient-results', 'history', 'patient-results'],
  ['?result=r1', 'history', 'patient-results'],
  ['#followups', 'history', 'followups-heading'],
  ['#treatment-episodes', 'history', 'treatment-episodes-heading'],
  ['?followup=f1', 'history', null],
  ['?followup=f1&tab=history#followups', 'history', 'followups-heading'],
  ['?followup=f1#followups', 'history', null],
  ['?followup=f1&fromFollowups=assignment%3Dmine#followups', 'history', null],
  ['#demographics-heading', 'history', 'demographics-heading'],
  ['?tab=medications', 'medications', null],
  ['?tab=genes', 'genes', null],
  ['?tab=lab', 'lab', null],
  ['?tab=history', 'history', null],
  // A section named in the address wins over the tab that was open when it was followed.
  ['?tab=genes#patient-results', 'history', 'patient-results'],
  // A chosen tab wins over a result or a follow-up still in the address: the form it holds open stays, in its own tab.
  ['?result=r1&tab=genes', 'genes', null],
  ['?followup=f1&tab=medications', 'medications', null],
  // Unknown values.
  ['?tab=everything', 'medications', null],
  ['?tab=', 'medications', null],
  ['#somewhere-else', 'medications', null],
  ['#constructor', 'medications', null],
];

describe('which tab an address opens (specs/066 5.1, A4)', () => {
  it.each(LINKS)('%s opens %s', (address, tab, section) => {
    expect(patientTarget(at(address), ALL)).toEqual({ tab, section });
  });

  it('covers every section a link may name', () => {
    const covered = LINKS.map(([address]) => at(address).hash.slice(1));
    expect(Object.keys(SECTION_LINKS).filter((section) => !covered.includes(section))).toEqual([]);
  });

  it('opens Medications for a tab the person may not see, and names no section', () => {
    const reader = tabsFor(['reader']);
    expect(patientTarget(at('?tab=lab'), reader)).toEqual({ tab: 'medications', section: null });
    expect(patientTarget(at('#patient-lab-orders-heading'), reader)).toEqual({ tab: 'medications', section: null });
    expect(patientTarget(at('?tab=genes'), tabsFor(['admin']))).toEqual({ tab: 'medications', section: null });
  });
});

describe('the tabs each role may open', () => {
  it.each([
    [['clinician'], PATIENT_TABS],
    [['reviewer'], ['medications', 'genes', 'history']],
    [['reader'], ['medications', 'genes', 'history']],
    [['admin'], ['medications', 'history']],
    [['admin', 'clinician'], PATIENT_TABS],
  ] as const)('%s', (roles, tabs) => {
    expect(tabsFor(roles)).toEqual(tabs);
  });
});

it('choosing a tab keeps the rest of the address', () => {
  expect(withTab('?followup=f1&fromFollowups=x', 'genes')).toBe('?followup=f1&fromFollowups=x&tab=genes');
  expect(withTab('?tab=genes&result=r1', 'history')).toBe('?tab=history&result=r1');
});
