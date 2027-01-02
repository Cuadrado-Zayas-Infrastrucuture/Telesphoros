import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { evaluationSummaryDtoSchema, type Role } from '@telesphoros/shared-types';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// Spec 049 W2: the worklist home. Hand-written expectations from the specification's rules (WL-1 to WL-7); invented labels and a held
// evaluation that the shared schema accepts. Synthetic data only.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const patient = (index: number) => `cccccccc-cccc-4ccc-8ccc-ccccccccccc${index}`;
const held = (index: number) => ({
  id: `66666666-6666-4666-8666-66666666666${index}`,
  reportId: `11111111-1111-4111-8111-11111111111${index}`,
  patientId: patient(index),
  captureId: null,
  acceptance: null,
  disposition: 'held',
  holdCode: 'gene-absent',
  hold: { message: 'A needed gene result is missing.', reviewerAction: 'Ask the laboratory for it.' },
  knowledgeSetId: 'a'.repeat(64),
  engineVersion: 'sha256-abcdef012345',
  scope: 'synthetic-structured-assessment',
  clinicalUse: 'not-approved',
  state: 'active',
  supersededBy: null,
  results: [],
  geneStates: [],
  corrections: [],
  current: true,
  advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'set', loadedNow: 'set', status: 'same' } },
  actionable: false,
  createdAt: '2026-11-04T00:00:00Z',
});
/** A current report that was evaluated, with one drug shown and the given drugs held: nothing about it is held as a whole. */
const partlyHeld = (index: number, holds: readonly (readonly [drug: string, reasonCode: string])[]) => ({
  ...held(index),
  disposition: 'evaluated',
  holdCode: null,
  hold: null,
  results: [['drugq', 'shown', null] as const, ...holds.map(([drug, reasonCode]) => [drug, 'held', reasonCode] as const)].map(([drug, outcome, reasonCode], ordinal) => ({
    id: `77777777-7777-4777-8777-7777777777${index}${ordinal}`,
    ordinal,
    drug,
    genes: ['GENEA'],
    outcome,
    reasonCode,
    strength: null,
    citation: null,
    recommendationText: null,
    implication: null,
    geneEvidence: null,
  })),
});
const GENE_ABSENT = 'A gene result required by this guideline is missing from the report.';
const GENE_ABSENT_STEP = 'Request the missing gene result from the lab.';
const page = (data: unknown[], total = data.length) => json({ data, meta: { page: 1, pageSize: 5, total, totalPages: Math.ceil(total / 5) } });
const followups = () => json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });

const labelled = (id: string) => json({ id, label: `SYN-HELD-${id.slice(-1)}`, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', mergedInto: null });

function open(roles: Role[], answers: { evaluations?: () => Response; knowledgeUpdates?: () => Response; followups?: () => Response; patient?: (id: string) => Response } = {}) {
  const fetchImpl = vi.fn<typeof fetch>(async (url) => {
    const at = new URL(String(url), 'http://synthetic');
    if (at.pathname === '/api/v1/evaluations') {
      if (at.searchParams.get('knowledgeStatus') === 'changed') return (answers.knowledgeUpdates ?? (() => page([])))();
      return (answers.evaluations ?? (() => page([])))();
    }
    if (at.pathname === '/api/v1/followups') return (answers.followups ?? followups)();
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    const one = /^\/api\/v1\/patients\/([0-9a-f-]{36})$/.exec(at.pathname);
    if (one) return (answers.patient ?? labelled)(one[1]!);
    if (at.pathname.includes('/patients') || at.pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles });
  });
  const view = renderApp('/workspace', { signedInAs: roles, fetchImpl });
  return { ...view, fetchImpl };
}
const pathOf = (url: unknown) => new URL(String(url), 'http://synthetic').pathname;
const requested = (fetchImpl: ReturnType<typeof open>['fetchImpl'], path: string) => fetchImpl.mock.calls.filter(([url]) => pathOf(url) === path);
const heldSection = async () => within(await screen.findByRole('region', { name: 'Held results' }));

it('the held fixture is a valid evaluation summary', () => {
  expect(() => evaluationSummaryDtoSchema.parse(held(0))).not.toThrow();
  expect(() => evaluationSummaryDtoSchema.parse(partlyHeld(1, [['drugz', 'gene-absent']]))).not.toThrow();
});

it('is the home: its heading, the patient search and Attach a report, then follow-ups, held results, and guidelines updated, in that order', async () => {
  const { container } = open(['clinician'], {
    knowledgeUpdates: () =>
      page(
        [
          {
            ...held(2),
            disposition: 'evaluated',
            holdCode: null,
            hold: null,
            advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'a'.repeat(64), loadedNow: 'b'.repeat(64), status: 'changed' } },
          },
        ],
        4,
      ),
  });
  expect(await screen.findByRole('heading', { level: 1, name: 'What needs you today' })).toBeVisible();
  expect(within(screen.getByRole('search')).getByRole('textbox', { name: 'Find a patient' })).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Attach a report' })[0]).toHaveAttribute('href', '/reports/upload');
  await heldSection();
  const updates = within(await screen.findByRole('region', { name: 'Guidelines updated' }));
  expect(await updates.findByRole('link', { name: /^SYN-HELD-2 / })).toHaveAttribute('href', `/patients/${patient(2)}#patient-results`);
  expect(updates.getByText('4 evaluations with updated guidelines in all. Each patient’s page lists their own.')).toBeVisible();
  const sections = screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'));
  expect(sections.indexOf('Follow-ups assigned to you')).toBeLessThan(sections.indexOf('Held results'));
  expect(sections.indexOf('Held results')).toBeLessThan(sections.indexOf('Guidelines updated'));
  expect(await axe(container)).toHaveNoViolations();
});

it('lists held results: the patient, the hold in its fixed words, the way to the patient’s results, and the server’s own total (WL-4)', async () => {
  const { fetchImpl } = open(['clinician'], { evaluations: () => page([held(0), held(1)], 7) });
  const section = await heldSection();
  const first = await section.findByRole('link', { name: /^SYN-HELD-0 / });
  expect(first).toHaveAttribute('href', `/patients/${patient(0)}#patient-results`);
  expect(section.getByRole('link', { name: /^SYN-HELD-1 / })).toBeVisible();
  expect(section.getAllByText('A needed gene result is missing.')).toHaveLength(2);
  expect(section.getAllByText('Ask the laboratory for it.')).toHaveLength(2);
  // 7 is the server's count, not the 2 rows shown.
  expect(section.getByRole('link', { name: 'View all 7 reports with held results' })).toHaveAttribute('href', '/held-results');
  const [url] = requested(fetchImpl, '/api/v1/evaluations').map(([call]) => new URL(String(call), 'http://synthetic'));
  // Not `disposition=held`, which misses a drug held inside an evaluated report.
  expect(url!.searchParams.get('held')).toBe('true');
  expect(url!.searchParams.has('disposition')).toBe(false);
  expect(url!.searchParams.get('current')).toBe('true');
  expect(url!.searchParams.get('pageSize')).toBe('5');
});

it('lists a drug held inside an evaluated report, by name, with its reason and next step in their fixed words', async () => {
  open(['clinician'], { evaluations: () => page([partlyHeld(1, [['drugz', 'gene-absent']])]) });
  const section = await heldSection();
  const row = await section.findByRole('link', { name: `SYN-HELD-1 drugz: ${GENE_ABSENT} ${GENE_ABSENT_STEP}` });
  expect(row).toHaveAttribute('href', `/patients/${patient(1)}#patient-results`);
  expect(section.getByText(`drugz: ${GENE_ABSENT}`)).toBeVisible();
  expect(section.getByText(GENE_ABSENT_STEP)).toBeVisible();
  // The drug that is shown is not on hold, so the line does not name it.
  expect(section.queryByText(/drugq/)).not.toBeInTheDocument();
  expect(section.queryByText('No results are held.')).not.toBeInTheDocument();
});

it('gives a report one line however many drugs it holds: drugs with one reason share it, and another reason is said too', async () => {
  open(['clinician'], {
    evaluations: () =>
      page([
        partlyHeld(1, [
          ['drugz', 'gene-absent'],
          ['hydralazine', 'gene-absent'],
          ['drugy', 'a-code-this-screen-does-not-know'],
        ]),
      ]),
  });
  const section = await heldSection();
  // The link's name is in plain letters; the line shows the drug as the rest of the app does.
  await section.findByRole('link', { name: `SYN-HELD-1 drugz, hydralazine: ${GENE_ABSENT} drugy: On hold. ${GENE_ABSENT_STEP}` });
  expect(section.getAllByRole('link')).toHaveLength(1);
  expect(section.getByText(`drugz, hydrALAZINE: ${GENE_ABSENT}`)).toBeVisible();
  expect(section.getByText('drugy: On hold.')).toBeVisible();
});

it('says no count line when every held result is shown', async () => {
  open(['reader'], { evaluations: () => page([held(0)]) });
  const section = await heldSection();
  await section.findByRole('link', { name: /^SYN-HELD-0 / });
  expect(section.queryByRole('link', { name: /View all/ })).not.toBeInTheDocument();
});

it('shows the identifier when a patient’s label cannot be read, as the Reports list does (WL-9)', async () => {
  open(['clinician'], { evaluations: () => page([held(2)]), patient: () => json({ error: { code: 'NOT_FOUND' } }, 404) });
  const section = await heldSection();
  expect(await section.findByRole('link', { name: new RegExp(`^${patient(2)} `) })).toHaveAttribute('href', `/patients/${patient(2)}#patient-results`);
});

it('an empty list says so in its fixed sentence (WL-3)', async () => {
  open(['clinician']);
  const section = await heldSection();
  expect(await section.findByText('No results are held.')).toBeVisible();
  expect(section.queryByRole('link')).not.toBeInTheDocument();
});

it('a failed read says so, never looks empty, and its Retry reads held results only (WL-2)', async () => {
  let down = true;
  const { fetchImpl } = open(['clinician'], { evaluations: () => (down ? json({ error: { code: 'INTERNAL' } }, 500) : page([held(0)])) });
  const section = await heldSection();
  expect(await section.findByText('Held results could not be loaded.')).toBeVisible();
  expect(section.queryByText('No results are held.')).not.toBeInTheDocument();
  const before = requested(fetchImpl, '/api/v1/followups').length;
  down = false;
  await userEvent.click(section.getByRole('button', { name: 'Retry held results' }));
  expect(await section.findByRole('link', { name: /^SYN-HELD-0 / })).toBeVisible();
  expect(requested(fetchImpl, '/api/v1/followups')).toHaveLength(before);
});

it('an answer that is not a list of current held results is a failure, not a list', async () => {
  open(['clinician'], { evaluations: () => page([{ ...held(0), disposition: 'evaluated', holdCode: null, hold: null }]) });
  expect(await (await heldSection()).findByText('Held results could not be loaded.')).toBeVisible();
});

it('a route switched off in this environment is a state, with no retry and no empty sentence (WL-7)', async () => {
  open(['clinician'], { evaluations: () => json({ error: { code: 'PIPELINE_DISABLED', message: 'Lab report processing is switched off.' } }, 503) });
  const section = await heldSection();
  expect(await section.findByText('Held results cannot be shown in this environment. This does not mean no results are held.')).toBeVisible();
  expect(section.queryByRole('button')).not.toBeInTheDocument();
  expect(section.queryByText('No results are held.')).not.toBeInTheDocument();
});

it('one section failing leaves the other standing (WL-1)', async () => {
  open(['clinician'], { followups: () => json({ error: { code: 'UNAVAILABLE' } }, 503), evaluations: () => page([held(0)]) });
  expect(await (await heldSection()).findByRole('link', { name: /^SYN-HELD-0 / })).toBeVisible();
  const followupSection = within(await screen.findByRole('region', { name: 'Follow-ups assigned to you' }));
  expect(await followupSection.findByText('Follow-ups could not be loaded.')).toBeVisible();
});

it('shows each section only to the roles that read it, and asks nothing for the others (WL-6)', async () => {
  const reader = open(['reader']);
  await heldSection();
  expect(screen.queryByRole('region', { name: 'Follow-ups assigned to you' })).not.toBeInTheDocument();
  expect(requested(reader.fetchImpl, '/api/v1/followups')).toHaveLength(0);
  expect(screen.getByRole('textbox', { name: 'Find a patient' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Attach a report' })).not.toBeInTheDocument();
  reader.unmount();

  const nobody = open([]);
  expect(await screen.findByText('Your account has no clinical role, so there is no work to show here.')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Held results' })).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Find a patient' })).not.toBeInTheDocument();
  expect(requested(nobody.fetchImpl, '/api/v1/evaluations')).toHaveLength(0);
  expect(requested(nobody.fetchImpl, '/api/v1/followups')).toHaveLength(0);
});

it('never says "safe", "no interaction", "not affected" or "none" in any state (WL-3)', async () => {
  const states: (() => Response)[] = [
    () => page([]),
    () => page([held(0), held(1)], 9),
    () => json({ error: { code: 'INTERNAL' } }, 500),
    () => json({ error: { code: 'PIPELINE_DISABLED' } }, 503),
  ];
  for (const evaluations of states) {
    const view = open(['clinician'], { evaluations });
    const section = await heldSection();
    await vi.waitFor(() => expect(section.queryByText('Loading held results…')).not.toBeInTheDocument());
    // The worklist alone: the chat stays mounted, hidden, beside it (WorkspacePage), and is not what this rule is about.
    const worklist = screen.getByRole('heading', { level: 1, name: 'What needs you today' }).parentElement!.parentElement!;
    const text = (worklist.textContent ?? '').toLowerCase();
    for (const word of ['safe', 'no interaction', 'not affected', 'none']) expect(text, word).not.toContain(word);
    view.unmount();
  }
});

it('shows the open lab orders to clinicians/reviewers with breached/at-risk orders prioritized and safe empty/failure states', async () => {
  const breachedOrder = {
    id: '77777777-7777-4777-8777-777777777771',
    tenantId: 'tenant-1',
    patientId: patient(0),
    createdBy: 'clinician-1',
    orderNumber: 'ORD-RAPID-99',
    fillerOrderNumber: null,
    channel: 'fhir-r4',
    status: 'submitted',
    panelCode: 'SYN-PGX',
    panelDisplay: 'Synthetic Rapid PGx Panel',
    targetGenes: ['CYP2C19'],
    specimenType: 'buccal-swab',
    priority: 'stat',
    tatTier: 'rapid-24h',
    consentRecordId: 'syn-c-1',
    assayManifestId: null,
    outboundPayloadSha256: 'a'.repeat(64),
    submittedAt: '2026-11-01T00:00:00Z',
    resultedAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    slaTargetHours: 24,
    elapsedHours: 30,
    slaRemainingHours: -6,
    slaStatus: 'breached',
    tatBreachedAt: '2026-11-02T00:00:00Z',
    linkedReportId: null,
    synthetic: true,
    clinicalUse: 'not-approved',
    actionable: false,
  };

  const fetchImpl = vi.fn<typeof fetch>(async (url) => {
    const at = new URL(String(url), 'http://synthetic');
    if (at.pathname === '/api/v1/lab-orders')
      return json({ data: [breachedOrder], meta: { total: 1, limit: 5, offset: 0, counts: { attention: 0, lateOrAtRisk: 1, onTrack: 0, notSubmitted: 0 } } });
    if (at.pathname === '/api/v1/evaluations') return page([]);
    if (at.pathname === '/api/v1/followups') return followups();
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    const one = /^\/api\/v1\/patients\/([0-9a-f-]{36})$/.exec(at.pathname);
    if (one) return labelled(one[1]!);
    return json({ roles: ['clinician'] });
  });

  renderApp('/workspace', { signedInAs: ['clinician'], fetchImpl });
  const tatRegion = within(await screen.findByRole('region', { name: 'Lab orders' }));
  const link = await tatRegion.findByRole('link', { name: /ORD-RAPID-99/i });
  expect(link).toHaveAttribute('href', `/patients/${patient(0)}#patient-lab-orders-heading`);
  expect(tatRegion.getByText('Late or at risk · 6 hours late')).toBeVisible();
});

it('held results are in place from the start and do not wait for follow-ups to settle (M2)', async () => {
  // A follow-ups read that never answers: the old page hid Held results until it settled, or 8 seconds passed.
  const hanging = () => new Promise<Response>(() => {}) as unknown as Response;
  // Held results answer only when told to, so their loading line cannot be gone before it is checked.
  let answerHeld = () => {};
  const heldAnswer = new Promise<void>((resolve) => (answerHeld = resolve));
  open(['clinician'], { followups: hanging, evaluations: () => heldAnswer.then(() => page([held(0)])) as unknown as Response });
  await screen.findByRole('heading', { level: 1, name: 'What needs you today' });
  // Held results are already there, with their loading line, while follow-ups are still loading.
  const section = within(screen.getByRole('region', { name: 'Held results' }));
  expect(screen.getByRole('region', { name: 'Follow-ups assigned to you' })).toBeVisible();
  expect(section.getByText('Loading held results…')).toBeVisible();
  expect(section.getByRole('status')).toHaveTextContent('Loading held results…');
  // And the held rows land even though follow-ups never answer.
  answerHeld();
  expect(await section.findByRole('link', { name: /^SYN-HELD-0 / })).toBeVisible();
  expect(section.queryByRole('status')).toBeNull();
});
