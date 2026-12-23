import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { followupListSchema, type Role } from '@telesphoros/shared-types';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// Specs/038 D19: the home lists the follow-ups assigned to the person signed in, from the inbox read. Since spec 049 the home is the worklist,
// and this is its first section. Synthetic data only.

const NOW = '2026-11-12T12:00:00.000Z';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
// A name on the FDA Tall Man list, read from the list itself, so the expected spelling does not come from the code under test.
const TALL: string = (JSON.parse(readFileSync(resolve(__dirname, '../../../../packages/shared-types/src/drug-list/fda-tall-man.json'), 'utf8')) as { names: string[] }).names[0]!;
const entry = (index: number, dueState: 'overdue' | 'today' | 'upcoming', date: string) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index}`,
  threadId: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${index}`,
  patientId: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${index}`,
  patientLabel: `SYN-HOME-${index}`,
  medicationId: `dddddddd-dddd-4ddd-8ddd-ddddddddddd${index}`,
  medicationName: index === 0 ? TALL.toLowerCase() : `drug${index}`,
  decisionId: null,
  version: 1,
  action: 'schedule',
  assessment: null,
  note: 'Synthetic reminder.',
  noteRedacted: false,
  next: { date, timezone: 'America/Puerto_Rico', assignee: 'person-1' },
  createdAt: NOW,
  createdBy: 'person-1',
  current: true,
  dueState,
  needsReassignment: false,
});
const list = (items: unknown[], hasMore = false) => ({ currentActor: 'person-1', items, page: 1, hasMore, counts: { overdue: 1, today: 1, upcoming: 2, unassigned: 0 } });

function open(roles: Role[], mine: () => Response) {
  const fetchImpl = vi.fn<typeof fetch>(async (url) => {
    const at = new URL(String(url), 'http://synthetic');
    if (at.pathname === '/api/v1/followups') return at.searchParams.get('assignment') === 'mine' ? mine() : json(list([]));
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (at.pathname === '/api/v1/evaluations') return json({ data: [], meta: { page: 1, pageSize: 5, total: 0, totalPages: 0 } });
    if (at.pathname.includes('/patients') || at.pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles });
  });
  const view = renderApp('/workspace', { signedInAs: roles, fetchImpl });
  return { ...view, fetchImpl };
}
const section = async () => within(await screen.findByRole('region', { name: 'Follow-ups assigned to you' }));

it('the fixture is a valid follow-up list', () => {
  expect(() => followupListSchema.parse(list([entry(0, 'overdue', '2026-11-01')]))).not.toThrow();
});

it('lists the follow-ups assigned to the clinician: patient, medication, when it is due, and the way to open each', async () => {
  const items = [entry(0, 'overdue', '2026-11-01'), entry(1, 'today', '2026-11-12'), ...[2, 3, 4, 5].map((index) => entry(index, 'upcoming', `2026-11-2${index}`))];
  const { container, fetchImpl } = open(['clinician'], () => json(list(items)));
  const home = await section();
  const first = await home.findByRole('link', { name: `SYN-HOME-0 Follow up on ${TALL.toLowerCase()} Overdue, Nov 1, 2026` });
  expect(first).toHaveAttribute('href', `/patients/${items[0]!.patientId}?followup=${items[0]!.threadId}&fromFollowups=assignment%3Dmine%26status%3Dall#followups`);
  expect(within(first).getByText(TALL)).toBeVisible(); // a look-alike name is shown in its Tall Man form
  expect(home.getByText('Overdue, Nov 1, 2026')).toHaveClass('text-warning');
  expect(home.getByText('Due today, Nov 12, 2026')).not.toHaveClass('text-warning');
  // A starting point, not the list: five rows, and the way to the rest.
  expect(home.getAllByRole('listitem')).toHaveLength(5);
  expect(home.getByRole('link', { name: 'All follow-ups' })).toHaveAttribute('href', '/follow-ups');
  // An overdue reminder is a late task, and the section says it does not grade clinical urgency.
  expect(home.getByText('Overdue means the reminder date has passed. It does not indicate the level of clinical urgency.')).toBeVisible();
  expect(fetchImpl.mock.calls.some(([url]) => String(url).includes('/api/v1/followups?') && String(url).includes('assignment=mine'))).toBe(true);
  expect(await axe(container)).toHaveNoViolations();
});

it('says so when nothing is assigned, and makes no claim about overdue', async () => {
  open(['clinician'], () => json(list([])));
  const home = await section();
  expect(await home.findByText('No open follow-ups are assigned to you.')).toBeVisible();
  expect(home.queryByText(/Overdue/)).not.toBeInTheDocument();
  expect(home.queryByRole('listitem')).not.toBeInTheDocument();
  // The side menu no longer lists Follow-ups (spec 066 CW-D6), so the way there is here in every state.
  expect(home.getByRole('link', { name: 'All follow-ups' })).toHaveAttribute('href', '/follow-ups');
});

it('a failed read lists nothing, says so, and can be retried', async () => {
  let down = true;
  open(['clinician'], () => (down ? json({ error: { code: 'UNAVAILABLE' } }, 503) : json(list([entry(1, 'today', '2026-11-12')]))));
  const home = await section();
  expect(await home.findByText('Follow-ups could not be loaded.')).toBeVisible();
  expect(home.queryByText('No open follow-ups are assigned to you.')).not.toBeInTheDocument();
  expect(home.getByRole('link', { name: 'All follow-ups' })).toBeVisible();
  down = false;
  await userEvent.click(home.getByRole('button', { name: 'Retry follow-ups' }));
  expect(await home.findByRole('link', { name: /^SYN-HOME-1 Follow up on drug1 / })).toBeVisible();
});

it('a reviewer sees the same section; a reader and a member with no role do not, and no such read is made for them', async () => {
  const reviewer = open(['reviewer'], () => json(list([])));
  expect(await (await section()).findByText('No open follow-ups are assigned to you.')).toBeVisible();
  reviewer.unmount();
  for (const roles of [['reader'], []] as Role[][]) {
    const view = open(roles, () => json(list([entry(0, 'overdue', '2026-11-01')])));
    await screen.findByRole('heading', { level: 1, name: 'What needs you today' });
    expect(screen.queryByRole('region', { name: 'Follow-ups assigned to you' })).not.toBeInTheDocument();
    expect(view.fetchImpl.mock.calls.some(([url]) => String(url).includes('assignment=mine'))).toBe(false);
    view.unmount();
  }
});

it('shows the first-patient checklist when the account has no patients yet, and dismiss hides it', async () => {
  const { container } = open(['clinician'], () => json(list([])));
  const checklist = await screen.findByRole('region', { name: 'Get started with your first patient' });
  expect(within(checklist).getByRole('link', { name: 'Add your first patient' })).toHaveAttribute('href', '/patients/new');
  expect(within(checklist).getByRole('link', { name: 'Attach a report' })).toHaveAttribute('href', '/reports/upload');
  expect(within(checklist).getByRole('link', { name: 'Record medications, then check them' })).toHaveAttribute('href', '/patients');
  expect(within(checklist).getByRole('link', { name: 'Record a decision' })).toHaveAttribute('href', '/patients');
  expect(await axe(container)).toHaveNoViolations();
  await userEvent.click(within(checklist).getByRole('button', { name: 'Dismiss the first-patient checklist' }));
  expect(screen.queryByRole('region', { name: 'Get started with your first patient' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Get started' }));
  expect(await screen.findByRole('region', { name: 'Get started with your first patient' })).toBeInTheDocument();
});

it('tells a clinician that results waiting for a decision are not listed here, so an empty list is not read as nothing to do', async () => {
  const sentence = 'Results that still need a decision are not listed here. Open the patient to see them.';
  const clinician = open(['clinician'], () => json(list([])));
  expect(await screen.findByText(sentence)).toBeVisible();
  clinician.unmount();
  open(['reader'], () => json(list([])));
  await screen.findByRole('heading', { level: 1, name: 'What needs you today' });
  expect(screen.queryByText(sentence)).not.toBeInTheDocument();
});
