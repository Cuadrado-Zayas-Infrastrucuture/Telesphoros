import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Role } from '@telesphoros/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { labOrderTiming } from '@/lib/labOrdersWords';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';
import { labOrder, labOrdersServer } from '@/test/labOrdersServer';

// Spec 066 S1: the lab orders page. Hand-written expectations from section 8.1 and rules CW-2, CW-13, WL-2, WL-3, WL-4 and WL-7. Invented orders only.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function open(labOrders: (url: URL) => Response, roles: Role[] = ['clinician'], patient: (id: string) => Response = labelled) {
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const at = new URL(String(input), 'http://synthetic');
    if (at.pathname === '/api/v1/lab-orders') return labOrders(at);
    if (at.pathname === '/api/v1/followups')
      return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    const one = /^\/api\/v1\/patients\/([0-9a-f-]{36})$/.exec(at.pathname);
    if (one) return patient(one[1]!);
    if (at.pathname.includes('/patients') || at.pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles });
  });
  const view = renderApp('/lab-orders', { signedInAs: roles, fetchImpl });
  const asked = () =>
    fetchImpl.mock.calls
      .map(([input]) => new URL(String(input), 'http://synthetic'))
      .filter((url) => url.pathname === '/api/v1/lab-orders')
      .map((url) => url.search);
  return { ...view, asked };
}
const labelled = (id: string) => json({ id, label: `SYN-${Number(id.slice(-12))}`, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', mergedInto: null });
const row = (name: RegExp | string) => screen.findByRole('button', { name });
const detail = () => within(screen.getByRole('region', { name: 'Lab order' }));

const failed = labOrder(1, { status: 'failed', slaStatus: 'closed' });
const late = labOrder(2, { status: 'in-progress', slaStatus: 'breached', elapsedHours: 30, slaRemainingHours: -6 });
const atRisk = labOrder(3, { status: 'specimen-received', slaStatus: 'at-risk', elapsedHours: 20, slaRemainingHours: 4 });
const onTrack = labOrder(4, { createdBy: 'person-2' });
const draft = labOrder(5, { status: 'draft', submittedAt: null });
const everyGroup = [failed, late, atRisk, onTrack, draft];

afterEach(() => vi.unstubAllGlobals());

describe('the open lab orders', () => {
  it('shows each group in order with the server’s count, each order’s status, and its time only where it is timed', async () => {
    const { container } = open(labOrdersServer(everyGroup));
    await row(/SYN-1/);
    expect(screen.getByRole('heading', { level: 1, name: 'Lab orders' })).toBeVisible();
    const groups = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(groups.slice(0, 4)).toEqual(['Needs attention (1)', 'Late or at risk (2)', 'On track (1)', 'Not submitted (1)']);
    const rows = screen.getAllByRole('button', { name: /ORD-SYN-/ }).map((button) => button.textContent!.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual([
      'SYN-1 Failed, ORD-SYN-1',
      'SYN-2 In progress, ORD-SYN-2 6 hours late',
      'SYN-3 Specimen received, ORD-SYN-3 4 hours left',
      'SYN-4 Submitted, ORD-SYN-4 18 hours left',
      'SYN-5 Draft, ORD-SYN-5',
    ]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('opens the first order beside the list, then the one chosen, and leads to that patient’s lab orders', async () => {
    const { router } = open(labOrdersServer(everyGroup));
    await row(/SYN-1/);
    expect(detail().getByRole('heading', { name: 'SYN-1' })).toBeVisible();
    await userEvent.click(await row(/SYN-3/));
    expect(detail().getByRole('heading', { name: 'SYN-3' })).toBeVisible();
    expect(detail().getByText('4 hours left, target 24 hours')).toBeVisible();
    expect(await row(/SYN-3/)).toHaveAttribute('aria-current', 'true');
    expect(detail().getByRole('link', { name: 'Open patient' })).toHaveAttribute('href', `/patients/${atRisk.patientId}#patient-lab-orders-heading`);
    // CW-13: nothing about the order or the patient reaches the address.
    expect(router.state.location.pathname + router.state.location.search + router.state.location.hash).toBe('/lab-orders');
  });

  it('gives a reviewer the same list, and opens the patient page without the section a reviewer cannot see', async () => {
    open(labOrdersServer([late]), ['reviewer']);
    await row(/SYN-2/);
    expect(detail().getByRole('link', { name: 'Open patient' })).toHaveAttribute('href', `/patients/${late.patientId}`);
  });

  it('Ordered by you asks the server for the caller’s own, and All asks for everything again', async () => {
    const { asked } = open(labOrdersServer(everyGroup));
    await row(/SYN-4/);
    const mine = screen.getByRole('button', { name: 'Ordered by you' });
    expect(mine).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(mine);
    expect(await screen.findByText(/1 to 4 of 4 open lab orders\./)).toBeVisible();
    expect(screen.queryByRole('button', { name: /SYN-4/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ordered by you' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(await row(/SYN-4/)).toBeVisible();
    expect(asked()).toEqual(['?open=true&limit=20&offset=0', '?open=true&limit=20&offset=0&mine=true', '?open=true&limit=20&offset=0']);
  });

  it('pages over every open order; a group’s count stays the whole group’s', async () => {
    open(labOrdersServer(Array.from({ length: 45 }, (_, i) => labOrder(i + 1))));
    await row(/ORD-SYN-1$|ORD-SYN-1 /);
    expect(screen.getByText(/1 to 20 of 45 open lab orders\./)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'More lab orders' }));
    expect(await screen.findByText(/21 to 40 of 45/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'More lab orders' }));
    expect(await screen.findByText(/41 to 45 of 45/)).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'On track (45)' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /ORD-SYN-/ })).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'More lab orders' })).toBeDisabled();
  });

  it('shows the identifier when a patient’s label cannot be read, and still lists the order', async () => {
    open(labOrdersServer([late]), ['clinician'], () => json({ error: { code: 'INTERNAL' } }, 500));
    expect(await row(new RegExp(late.patientId))).toBeVisible();
  });
});

describe('the four states', () => {
  it('says it is loading until the answer lands', async () => {
    open((() => new Promise<Response>(() => {})) as unknown as () => Response);
    expect(await screen.findByText('Loading lab orders…')).toBeInTheDocument();
  });

  it('says in fixed words that nothing is open, apart from having ordered none', async () => {
    open(labOrdersServer([onTrack]));
    await row(/SYN-4/);
    await userEvent.click(screen.getByRole('button', { name: 'Ordered by you' }));
    expect(await screen.findByText(/^You have no open lab orders\./)).toBeVisible();
    expect(screen.queryByText('No open lab orders.')).not.toBeInTheDocument();
  });

  it.each([
    ['a server error', () => json({ error: { code: 'INTERNAL' } }, 500)],
    ['a 503 that is not the switch', () => json({ error: { code: 'UNAVAILABLE' } }, 503)],
    ['a 404', () => json({ error: { code: 'NOT_FOUND' } }, 404)],
    ['the old answer without counts', () => json({ data: [late] })],
    [
      'counts that do not add up to the total',
      () => json({ data: [late], meta: { total: 9, limit: 20, offset: 0, counts: { attention: 0, lateOrAtRisk: 1, onTrack: 0, notSubmitted: 0 } } }),
    ],
    [
      'an order that is not open',
      () =>
        json({
          data: [labOrder(9, { status: 'resulted', slaStatus: 'met' })],
          meta: { total: 1, limit: 20, offset: 0, counts: { attention: 0, lateOrAtRisk: 0, onTrack: 1, notSubmitted: 0 } },
        }),
    ],
  ])('%s is a failure with Retry, never an empty list', async (_what, answer) => {
    let down = true;
    const server = labOrdersServer([late]);
    open((url) => (down ? answer() : server(url)));
    expect(await screen.findByRole('alert')).toHaveTextContent('Lab orders could not be loaded.');
    expect(screen.queryByText(/no open lab orders|switched off/i)).not.toBeInTheDocument();
    down = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry lab orders' }));
    expect(await row(/SYN-2/)).toBeVisible();
  });

  it('switched off is a state: no Retry and no empty sentence', async () => {
    open(() => json({ error: { code: 'PIPELINE_DISABLED' } }, 503));
    expect(await screen.findByText('Lab orders are switched off in this environment. This does not mean no orders are open.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry lab orders' })).not.toBeInTheDocument();
  });
});

it.each([[['reader']], [['admin']], [[]]] as Role[][][])('%j has no page and makes no request for lab orders', async (roles) => {
  const { asked } = open(labOrdersServer(everyGroup), roles);
  expect(await screen.findByRole('heading', { level: 1, name: 'You do not have access to this page' })).toBeVisible();
  expect(asked()).toEqual([]);
});

it('on a small screen the list and the order are separate views, and focus follows both ways', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ media: query, matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  open(labOrdersServer(everyGroup));
  await row(/SYN-1/);
  expect(screen.queryByRole('region', { name: 'Lab order' })).not.toBeInTheDocument();
  await userEvent.click(await row(/SYN-3/));
  expect(detail().getByRole('heading', { name: 'SYN-3' })).toHaveFocus();
  expect(screen.queryByRole('button', { name: /ORD-SYN-/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'All lab orders' }));
  expect(await row(/SYN-3/)).toHaveFocus();
});

it.each([
  [{ slaStatus: 'on-track', slaRemainingHours: 18.99 }, '18 hours left'],
  [{ slaStatus: 'at-risk', slaRemainingHours: 1 }, '1 hour left'],
  [{ slaStatus: 'at-risk', slaRemainingHours: 0.4 }, 'Less than 1 hour left'],
  [{ slaStatus: 'breached', slaRemainingHours: 0 }, 'Less than 1 hour late'],
  [{ slaStatus: 'breached', slaRemainingHours: -1.5 }, '1 hour late'],
  [{ slaStatus: 'breached', slaRemainingHours: 3 }, 'Late'],
  [{ slaStatus: 'on-track', slaRemainingHours: null }, 'Time left is not known'],
  [{ status: 'draft', slaStatus: 'breached', slaRemainingHours: -90 }, null],
  [{ status: 'failed', slaStatus: 'closed', slaRemainingHours: -90 }, null],
] as const)('the time of %j reads %s', (over, words) => {
  expect(labOrderTiming(labOrder(1, over))).toBe(words);
});
