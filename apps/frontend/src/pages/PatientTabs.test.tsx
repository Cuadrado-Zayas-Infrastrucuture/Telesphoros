import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { evaluationSummaryDtoSchema, genomicProfileDtoSchema, type EvaluationSummaryDto, type GenomicProfileDto, type Role } from '@telesphoros/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { LIST_WORDS, PROFILE_WORDS } from '@/lib/genomicProfileWords';
import { PATIENT_PAGE_WORDS } from '@/lib/words/patient';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// The patient page's tabs (specs/066 slice S2). Synthetic patient, invented drugs and genes, placeholder wording: nothing here is CPIC content.
const words = PATIENT_PAGE_WORDS.en;
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const NAME = 'Zzyzx-Needle';
const NOW = '2026-10-31T12:00:00.000Z';
const id = (kind: number, n: number) => `${String(kind).repeat(8)}-${String(kind).repeat(4)}-4${String(kind).repeat(3)}-8${String(kind).repeat(3)}-${String(n).padStart(12, '0')}`;
const v1 = { version: 1, createdAt: '2026-10-30T12:00:00.000Z', createdBy: 'person-1', sex: null, birthYear: 1980, ethnicity: null };
const v2 = { ...v1, version: 2, createdAt: NOW, sex: 'female' };
const DEMOGRAPHICS = { patientId: ID, current: true, givenName: NAME, familyName: 'Testcase', dateOfBirth: '1980-02-29', ageYears: 46, ...v2, versions: [v1, v2] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const OUTCOMES = ['shown', 'held', 'no-published-recommendation'] as const;
const WORDS = ['review', 'held', 'no-recommendation'] as const;
/** Twenty medicines, the busiest patient the page is meant for (specs/066 A7). */
const profile: GenomicProfileDto = {
  patientId: ID,
  clinicalUse: 'not-approved',
  capped: false,
  genes: [
    {
      gene: 'GENEA',
      status: 'resolved',
      sources: [
        {
          evaluationId: id(6, 1),
          reportId: id(1, 1),
          evaluatedAt: NOW,
          state: 'canonical',
          phenotype: 'Synthetic Poor',
          diplotype: '*2/*2',
          activityScore: null,
          reasonCode: null,
        },
      ],
    },
  ],
  awaitingLinkReview: [],
  medications: Array.from({ length: 20 }, (_, i) => ({
    rxcui: String(50000 + i),
    name: `syn-medicine-${String(i + 1).padStart(2, '0')}`,
    word: i % 4 === 3 ? ('no-guideline-loaded' as const) : WORDS[i % 4]!,
    knowledgeChanged: i === 0,
    conflict: false,
    results:
      i % 4 === 3
        ? []
        : [
            {
              evaluationId: id(6, 1),
              resultId: id(5, i + 1),
              outcome: OUTCOMES[i % 4]!,
              reasonCode: null,
              strength: i % 4 === 0 ? 'Strong' : null,
              recommendationText: i % 4 === 0 ? '[Synthetic recommendation text]' : null,
              implication: null,
              citation: null,
              genes: ['GENEA'],
            },
          ],
  })),
  check: null,
};
const evaluation = (n: number, results: { n: number; drug: string; outcome: string }[], extra: Partial<EvaluationSummaryDto> = {}) =>
  ({
    id: id(6, n),
    reportId: id(1, n),
    patientId: ID,
    captureId: null,
    acceptance: null,
    disposition: 'evaluated',
    holdCode: null,
    hold: null,
    knowledgeSetId: 'a'.repeat(64),
    engineVersion: 'sha256-abcdef012345',
    scope: 'synthetic-structured-assessment',
    clinicalUse: 'not-approved',
    state: 'active',
    supersededBy: null,
    geneStates: [],
    corrections: [],
    current: true,
    advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'set', loadedNow: 'set', status: 'same' } },
    actionable: false,
    createdAt: `2026-10-${String(10 + n)}T12:00:00.000Z`,
    results: results.map((result, ordinal) => ({
      id: id(5, result.n),
      ordinal,
      drug: result.drug,
      genes: ['GENEA'],
      outcome: result.outcome,
      reasonCode: null,
      strength: null,
      citation: null,
      recommendationText: null,
      implication: null,
      geneEvidence: null,
    })),
    ...extra,
  }) as unknown as EvaluationSummaryDto;

interface Stub {
  history?: (resultId: string) => Response;
  roles: Role[];
  evaluations: EvaluationSummaryDto[] | 'fails';
  overdue: number | 'fails';
  profile: 'served' | 'fails' | 'no-medicines';
  identity: 'found' | 'unavailable';
}
const defaults: Stub = { roles: ['clinician'], evaluations: [], overdue: 0, profile: 'served', identity: 'found' };
async function open(at = '', options: Partial<Stub> = {}) {
  const stub = { ...defaults, ...options };
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), 'http://synthetic');
    const path = url.pathname;
    if (stub.history && path.endsWith('/clinician-decisions')) return stub.history(path.split('/').at(-2)!);
    if (path.endsWith('/genomic-profile')) return stub.profile === 'fails' ? json({}, 500) : json(stub.profile === 'served' ? profile : { ...profile, medications: [] });
    if (path.endsWith('/demographics'))
      return stub.identity === 'found' ? json(url.searchParams.get('version') === '1' ? { ...DEMOGRAPHICS, ...v1, current: false } : DEMOGRAPHICS) : json({}, 503);
    if (path === `/api/v1/patients/${ID}`) return json({ id: ID, label: 'SYN-TABS', createdAt: NOW, updatedAt: NOW, mergedInto: null });
    if (path.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (path === '/api/v1/evaluations') {
      if (stub.evaluations === 'fails') return json({}, 500);
      const page = Number(url.searchParams.get('page') ?? 1);
      const total = stub.evaluations.length;
      return json({ data: stub.evaluations.slice((page - 1) * 10, page * 10), meta: { page, pageSize: 10, total, totalPages: Math.ceil(total / 10) } });
    }
    if (path.endsWith('/followups'))
      return stub.overdue === 'fails'
        ? json({}, 500)
        : json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: stub.overdue, today: 0, upcoming: 0, unassigned: 0 } });
    if (path.endsWith('/medications')) return json({ items: [] });
    if (path.includes('/patients') || path.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles: stub.roles });
  });
  const view = renderApp(`/patients/${ID}${at}`, { signedInAs: stub.roles, fetchImpl });
  await screen.findByRole('tablist', { name: words.tabsLabel });
  const requests = (part: string) => fetchImpl.mock.calls.filter(([input]) => String(input).includes(part)).length;
  return { ...view, requests, fetchImpl };
}
const tab = (name: string) => screen.getByRole('tab', { name });
const selected = () => screen.getByRole('tab', { selected: true }).textContent;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

it('the fixtures are valid, so the cases below test the page and not the fixtures', () => {
  expect(() => genomicProfileDtoSchema.parse(profile)).not.toThrow();
  expect(() => evaluationSummaryDtoSchema.parse(evaluation(1, [{ n: 1, drug: 'drugq', outcome: 'held' }]))).not.toThrow();
});

describe('medication review', () => {
  const reviewed = evaluation(
    1,
    [1, 5, 9, 13, 17].map((n) => ({ n, drug: `syn-medicine-${String(n).padStart(2, '0')}`, outcome: 'shown' })),
  );
  const history = (resultId: string) =>
    resultId === id(5, 5)
      ? json({}, 503)
      : json({
          resultId,
          evaluationId: id(6, 1),
          patientId: ID,
          basis: [resultId === id(5, 9) ? 'disputed' : 'active'],
          headEntryId: null,
          currentDecisionId: null,
          entries: [],
          clinicalUse: 'not-approved',
          actionable: false,
        });
  it('opens only pending recommendations in order, skipping failed and disputed histories without a write', async () => {
    const { fetchImpl, router } = await open('', { evaluations: [reviewed], history });
    await screen.findByRole('region', { name: 'Medicine list' });
    const next = await screen.findByRole('button', { name: 'Review next' }, { timeout: 3000 });
    await waitFor(() => expect(next).toBeEnabled());
    const start = router.state.location;
    const before = fetchImpl.mock.calls.length;
    await userEvent.click(next);
    expect(screen.getByRole('heading', { name: 'syn-medicine-13' })).toHaveFocus();
    await userEvent.click(next);
    expect(screen.getByRole('heading', { name: 'syn-medicine-17' })).toHaveFocus();
    expect(router.state.location).toEqual(start);
    expect(fetchImpl.mock.calls.slice(before).every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
    expect(screen.queryByText(LIST_WORDS.decided)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Filter medications'), 'pending');
    expect(within(screen.getByRole('region', { name: 'Medicine list' })).getAllByRole('button', { name: /^syn-medicine/ })).toHaveLength(3);
  });

  it('keeps holds accessible, filters locally, and never displays a stale selection for an empty search', async () => {
    const { router } = await open();
    await screen.findByRole('region', { name: 'Medicine list' });
    const search = screen.getByRole('searchbox', { name: 'Find medication' });
    await userEvent.selectOptions(screen.getByLabelText('Filter medications'), 'held');
    expect(screen.getByRole('article', { name: 'syn-medicine-02' })).toBeVisible();
    await userEvent.type(search, 'MEDICINE-06');
    expect(screen.getByRole('article', { name: 'syn-medicine-06' })).toBeVisible();
    await userEvent.type(search, 'X');
    expect(screen.queryByRole('article', { name: /syn-medicine/ })).not.toBeInTheDocument();
    expect(screen.getByText('No matching medications.')).toBeVisible();
    expect(router.state.location.search).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(search).toHaveFocus();
    expect(screen.getByRole('article', { name: 'syn-medicine-01' })).toBeVisible();
  });

  it('keeps decision filters and review navigation out of a reader’s view', async () => {
    const { requests } = await open('', { roles: ['reader'] });
    await screen.findByRole('region', { name: 'Medicine list' });
    screen.getByLabelText('Filter medications');
    expect(screen.queryByRole('option', { name: /Needs review|Recorded/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review next' })).not.toBeInTheDocument();
    expect(requests('/clinician-decisions')).toBe(0);
  });
});

describe('patient shortcuts', () => {
  it('reaches the existing chart sections without dropping the query or opening a second panel', async () => {
    await open('?tab=genes&fromFollowups=assignment%3Dmine');
    const links = within(screen.getByRole('navigation', { name: 'Patient shortcuts' }));
    for (const [label, heading] of [
      ['Timeline', 'timeline-heading'],
      ['Results', 'patient-results'],
      ['Follow-ups', 'followups-heading'],
      ['Demographics', 'demographics-heading'],
    ] as const) {
      const link = links.getByRole('link', { name: label });
      expect(link.getAttribute('href')).toContain('fromFollowups=assignment%3Dmine');
      await userEvent.click(link);
      expect(selected()).toBe('History');
      await waitFor(() => expect(document.getElementById(heading)).toHaveFocus());
    }
    await userEvent.click(await screen.findByRole('link', { name: 'Check medicine' }));
    expect(selected()).toBe('Medications');
    await waitFor(() => expect(document.getElementById('genomic-check-heading')).toHaveFocus());
  });

  it('keeps restricted actions out of the shortcuts for readers and unknown identities', async () => {
    const { unmount } = await open('', { roles: ['reader'] });
    const links = within(screen.getByRole('navigation', { name: 'Patient shortcuts' }));
    expect(links.getAllByRole('link').map((link) => link.textContent)).toEqual(['Timeline', 'Demographics']);
    unmount();
    await open('', { identity: 'unavailable' });
    await screen.findByRole('button', { name: 'Export' });
    expect(screen.queryByRole('navigation', { name: 'Patient shortcuts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Check medicine' })).not.toBeInTheDocument();
  });
});

describe('tabs', () => {
  it('opens on Medications, with the identity above the tabs (CW-1)', async () => {
    await open();
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual(['Medications', 'Genes', 'Lab', 'History']);
    expect(selected()).toBe('Medications');
    const banner = await screen.findByRole('group', { name: 'Patient identity' });
    expect(banner.compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('moves with the arrow keys, Home and End, and is one tab stop', async () => {
    await open();
    const stops = () => screen.getAllByRole('tab').filter((item) => item.tabIndex === 0);
    tab('Medications').focus();
    for (const [key, name] of [
      ['{ArrowRight}', 'Genes'],
      ['{End}', 'History'],
      ['{ArrowRight}', 'Medications'],
      ['{ArrowLeft}', 'History'],
      ['{Home}', 'Medications'],
    ] as const) {
      await userEvent.keyboard(key);
      expect(tab(name)).toHaveFocus();
      expect(selected()).toBe(name);
      expect(stops()).toEqual([tab(name)]);
      expect(screen.getByRole('tabpanel')).toHaveAccessibleName(name);
    }
  });

  it.each([
    [['reader'], ['Medications', 'Genes', 'History']],
    [['reviewer'], ['Medications', 'Genes', 'History']],
  ] as [Role[], string[]][])('gives %s only the tabs those roles may open', async (roles, names) => {
    await open('?tab=lab', { roles });
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual(names);
    expect(selected()).toBe('Medications');
  });

  it.each([
    ['#genomic-profile-heading', 'Medications', 'genomic-profile-heading'],
    ['#genomic-check-heading', 'Medications', 'genomic-check-heading'],
    ['#medications-heading', 'Medications', 'medications-heading'],
    ['#patient-lab-orders-heading', 'Lab', 'patient-lab-orders-heading'],
    ['#patient-results', 'History', 'patient-results'],
    [`?result=${id(5, 1)}`, 'History', 'patient-results'],
    ['#followups', 'History', 'followups-heading'],
    ['#demographics-heading', 'History', 'demographics-heading'],
  ])('an old link %s opens %s and takes focus to its section (A4)', async (at, name, section) => {
    await open(at);
    expect(selected()).toBe(name);
    await waitFor(() => expect(document.activeElement?.id).toBe(section));
    expect(document.activeElement).toBeVisible();
  });

  it('never pulls focus away from someone who has started to work while a linked section loads', async () => {
    const { router } = await open();
    await act(async () => {
      await router.navigate(`/patients/${ID}#not-a-section`);
    });
    tab('Genes').focus();
    await act(async () => {
      await router.navigate(`/patients/${ID}?tab=genes`);
    });
    expect(tab('Genes')).toHaveFocus();
  });

  it('keeps an unsaved form when the tab changes, and the name on every tab while an earlier version is viewed', async () => {
    await open('?tab=history');
    const section = within(await screen.findByRole('region', { name: 'Demographics' }));
    await userEvent.click(await section.findByRole('button', { name: 'Correct' }));
    const given = section.getByRole('textbox', { name: /^Given name/ });
    await userEvent.clear(given);
    await userEvent.type(given, 'Half-typed');
    await userEvent.click(tab('Genes'));
    expect(given).not.toBeVisible();
    await userEvent.click(tab('History'));
    expect(given).toBeVisible();
    expect(given).toHaveValue('Half-typed');
    await userEvent.click(section.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(section.getByRole('button', { name: 'View' }));
    await section.findByText(/Showing version 1/);
    await userEvent.click(tab('Medications'));
    expect(screen.getByRole('group', { name: 'Patient identity' })).toHaveTextContent(NAME);
  });

  it('keeps one failing section to itself: the medications can still be managed when the profile cannot be read', async () => {
    await open('#medications-heading', { profile: 'fails' });
    expect(await screen.findByText(PROFILE_WORDS.failed)).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Add medication' })).toBeVisible();
    await userEvent.click(tab('History'));
    expect(await screen.findByRole('region', { name: 'Demographics' })).toBeVisible();
  });

  it('opens "Manage medications" by itself when no medicine is recorded, and keeps it folded when there is a list', async () => {
    const { unmount } = await open('', { profile: 'no-medicines' });
    expect(await screen.findByRole('button', { name: 'Add medication' })).toBeVisible();
    unmount();
    await open();
    await screen.findByRole('article', { name: 'syn-medicine-01' });
    expect(screen.getByRole('button', { name: words.manageMedications })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Add medication' })).not.toBeInTheDocument();
  });

  it('puts no name, date of birth or medicine in the address, whatever is opened (CW-13)', async () => {
    const { router } = await open();
    await userEvent.click(await screen.findByRole('button', { name: /^syn-medicine-05/ }));
    await userEvent.click(tab('Genes'));
    await userEvent.click(tab('Medications'));
    expect(screen.getByRole('article', { name: 'syn-medicine-05' })).toBeVisible();
    const { pathname, search, hash } = router.state.location;
    expect(`${pathname}${search}${hash}`).toBe(`/patients/${ID}?tab=medications`);
  });
});

describe('above the tabs', () => {
  it('says when a follow-up is overdue, and links to it, whichever tab is open', async () => {
    await open('?tab=genes', { overdue: 2 });
    expect(await screen.findByText('2 follow-ups are overdue.')).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: words.openFollowups }));
    expect(selected()).toBe('History');
  });

  it('says when the follow-ups could not be read, and says nothing when none is overdue', async () => {
    const { unmount } = await open('', { overdue: 'fails' });
    expect(await screen.findByText(words.followupsUnread)).toBeVisible();
    unmount();
    await open();
    await screen.findByRole('article', { name: 'syn-medicine-01' });
    expect(screen.queryByRole('link', { name: words.openFollowups })).not.toBeInTheDocument();
  });

  it('has one Export button: it opens the two summaries, closes with Escape, and takes focus back when a summary closes', async () => {
    await open();
    const button = await screen.findByRole('button', { name: words.exportMenu });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    await userEvent.click(button);
    const choices = within(document.getElementById(button.getAttribute('aria-controls')!)!).getAllByRole('button');
    expect(choices).toHaveLength(2);
    await userEvent.click(choices[0]!);
    expect(await screen.findByText(/SBAR/, { selector: 'h3' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^Close/ }));
    expect(button).toHaveFocus();
  });

  it('does not offer the handover summary to a reader or while the patient identity is unknown', async () => {
    for (const options of [{ roles: ['reader'] as Role[] }, { identity: 'unavailable' as const }]) {
      const { unmount } = await open('', options);
      const button = await screen.findByRole('button', { name: words.exportMenu });
      await userEvent.click(button);
      const choices = within(document.getElementById(button.getAttribute('aria-controls')!)!).getAllByRole('button');
      expect(choices.map((item) => item.textContent)).not.toContain(expect.stringMatching(/handover/i));
      expect(choices).toHaveLength(1);
      unmount();
    }
  });

  it('refreshes recorded decisions on the medicine list when the browser window regains focus', async () => {
    let decided = false;
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input), 'http://synthetic');
      const path = url.pathname;
      if (path.endsWith('/genomic-profile')) return json({ ...profile, medications: [profile.medications[0]!] });
      if (path.endsWith('/demographics')) return json(DEMOGRAPHICS);
      if (path === `/api/v1/patients/${ID}`) return json({ id: ID, label: 'SYN-TABS', createdAt: NOW, updatedAt: NOW, mergedInto: null });
      if (path.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
      if (path === '/api/v1/evaluations') return json({ data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
      if (path.endsWith('/followups')) return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
      if (path.endsWith('/clinician-decisions')) {
        const entryId = id(9, 1);
        return json({
          resultId: id(5, 1),
          evaluationId: id(6, 1),
          patientId: ID,
          basis: ['active'],
          headEntryId: decided ? entryId : null,
          currentDecisionId: decided ? entryId : null,
          entries: decided
            ? [
                {
                  id: entryId,
                  resultId: id(5, 1),
                  evaluationId: id(6, 1),
                  patientId: ID,
                  createdBy: 'person-1',
                  authorRoles: ['clinician'],
                  entryKind: 'decision',
                  previousEntryId: null,
                  response: 'accepted',
                  detailCodes: [],
                  reviewBy: null,
                  note: null,
                  vocabularyVersion: 'cdr-v1',
                  eligibilityPolicy: 'cdr-eligibility-v1',
                  occurredAt: NOW,
                  occurredAtSource: 'recorded',
                  createdAt: NOW,
                },
              ]
            : [],
          clinicalUse: 'not-approved',
          actionable: false,
        });
      }
      if (path.endsWith('/medications')) return json({ items: [] });
      return json({ roles: ['clinician'] });
    });
    renderApp(`/patients/${ID}`, { signedInAs: ['clinician'], fetchImpl });
    const row = await screen.findByRole('button', { name: /^syn-medicine-01/ });
    await waitFor(() => expect(fetchImpl.mock.calls.some(([input]) => String(input).includes('/clinician-decisions'))).toBe(true));
    expect(row).not.toHaveTextContent(LIST_WORDS.decided);
    decided = true;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(row).toHaveTextContent(LIST_WORDS.decided));
  });
});

describe('results for drugs not on the medication list', () => {
  const many = [
    // On the list already: the profile names this result.
    evaluation(1, [{ n: 1, drug: 'syn-medicine-01', outcome: 'shown' }]),
    evaluation(2, [
      { n: 101, drug: 'drugq', outcome: 'shown' },
      { n: 102, drug: 'drugz', outcome: 'held' },
    ]),
    evaluation(3, [{ n: 103, drug: 'drugq', outcome: 'shown' }]),
    evaluation(4, [], { disposition: 'held', hold: { message: 'Synthetic hold message.', reviewerAction: 'Synthetic action.' } }),
    // Not this patient's until a second person confirms the link: never shown as theirs.
    evaluation(5, [{ n: 105, drug: 'drugunconfirmed', outcome: 'shown' }], { advisory: { activeDisputes: 0, patientLink: 'unverified' } }),
    evaluation(6, [{ n: 106, drug: 'drugold', outcome: 'shown' }], { current: false }),
  ];

  it('lists each with its outcome and a link to its newest stored result, and never one that is unconfirmed or replaced', async () => {
    await open('', { evaluations: many });
    const others = within(await screen.findByRole('list', { name: LIST_WORDS.othersHeading }));
    expect(others.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringMatching(/^Report checked .*On hold: needs reviewSynthetic hold message\.$/),
      'drugqRecommendation, 2 results',
      'drugzOn hold: needs review',
    ]);
    expect(others.getByRole('link', { name: 'drugq' })).toHaveAttribute('href', `/patients/${ID}?result=${id(5, 103)}`);
    await userEvent.click(others.getByRole('link', { name: 'drugz' }));
    expect(selected()).toBe('History');
    expect(await screen.findByRole('button', { name: 'drugz: On hold: needs review' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('reads every page, so a result past the first ten evaluations is listed and its link opens it', async () => {
    const filler = Array.from({ length: 10 }, (_, i) => evaluation(10 + i, [{ n: 200 + i, drug: `drugfiller${i}`, outcome: 'no-guideline' }]));
    await open('', { evaluations: [...filler, evaluation(3, [{ n: 300, drug: 'druglast', outcome: 'held' }])] });
    await userEvent.click(await screen.findByRole('link', { name: 'druglast' }));
    expect(await screen.findByRole('button', { name: 'druglast: On hold: needs review' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('says when they could not be read, instead of looking like there are none', async () => {
    await open('', { evaluations: 'fails' });
    expect(await screen.findByText(LIST_WORDS.othersFailed)).toBeVisible();
  });

  it('waits with the results while the identity is unknown, and is never read for a reader', async () => {
    const { unmount } = await open('', { evaluations: many, identity: 'unavailable' });
    await screen.findByRole('article', { name: 'syn-medicine-01' });
    expect(screen.getByText("Results, decisions and follow-ups open once the patient's identity has loaded.")).toBeVisible();
    expect(screen.queryByRole('link', { name: 'drugq' })).not.toBeInTheDocument();
    unmount();
    await open('', { evaluations: many, roles: ['reader'] });
    await screen.findByRole('article', { name: 'syn-medicine-01' });
    expect(screen.queryByText(LIST_WORDS.othersHeading)).not.toBeInTheDocument();
  });
});

it('with twenty medicines, no tab has a violation an automated check can find (A7)', async () => {
  const { container } = await open('', { overdue: 1, evaluations: [evaluation(2, [{ n: 101, drug: 'drugq', outcome: 'held' }])] });
  await screen.findByRole('list', { name: LIST_WORDS.othersHeading });
  for (const name of ['Medications', 'Genes', 'Lab', 'History']) {
    await userEvent.click(tab(name));
    expect(await axe(container)).toHaveNoViolations();
  }
}, 30_000);
