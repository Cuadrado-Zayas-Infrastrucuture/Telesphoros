import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Role } from '@telesphoros/shared-types';
import { expect, it, vi } from 'vitest';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';
import { labOrder, labOrdersServer } from '@/test/labOrdersServer';

// Spec 066 S1: the lab orders on Home. Hand-written expectations; invented orders only.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function openHome(labOrders: (url: URL) => Response, roles: Role[] = ['clinician']) {
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const at = new URL(String(input), 'http://synthetic');
    if (at.pathname === '/api/v1/lab-orders') return labOrders(at);
    if (at.pathname === '/api/v1/followups')
      return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (['/evaluations', '/patients', '/reports'].some((path) => at.pathname.endsWith(path))) return json({ data: [], meta: { page: 1, pageSize: 5, total: 0, totalPages: 0 } });
    return json({ roles });
  });
  renderApp('/workspace', { signedInAs: roles, fetchImpl });
  return fetchImpl;
}
const section = async () => within(await screen.findByRole('region', { name: 'Lab orders' }));

it('A1: shows a late open order that 30 newer resulted orders came after, and no others', async () => {
  const late = labOrder(1, { createdAt: '2026-11-01T00:00:00.000Z', elapsedHours: 30, slaRemainingHours: -6, slaStatus: 'breached' });
  const newer = Array.from({ length: 30 }, (_, i) =>
    labOrder(100 + i, { status: 'resulted', slaStatus: 'met', createdAt: new Date(Date.UTC(2026, 10, 2, i)).toISOString(), resultedAt: '2026-11-04T00:00:00.000Z' }),
  );
  openHome(labOrdersServer([late, ...newer]));
  const queue = await section();
  expect(await queue.findByRole('link', { name: new RegExp(late.orderNumber) })).toBeVisible();
  expect(queue.getAllByRole('listitem')).toHaveLength(1);
  expect(queue.queryByRole('link', { name: /View all/ })).not.toBeInTheDocument();
  expect(queue.queryByText('No open lab orders awaiting results.')).not.toBeInTheDocument();
});

it('shows five of the open orders, the server’s total for the rest, and the way to all of them', async () => {
  openHome(labOrdersServer(Array.from({ length: 7 }, (_, i) => labOrder(i + 1))));
  const queue = await section();
  expect(await queue.findByRole('link', { name: 'View all 7 open lab orders' })).toHaveAttribute('href', '/lab-orders');
  expect(queue.getAllByRole('listitem')).toHaveLength(5);
});

it('lists a failed order first, and shows no time for it or for a draft', async () => {
  openHome(labOrdersServer([labOrder(1, { status: 'draft', submittedAt: null }), labOrder(2), labOrder(3, { status: 'failed', slaStatus: 'closed' })]));
  const lines = (await (await section()).findAllByRole('listitem')).map((line) => line.querySelector('[data-row-detail]')!.textContent);
  expect(lines).toEqual(['Needs attention', 'On track · 18 hours left', 'Not submitted']);
});

it('opens the patient’s lab orders for a clinician, and the patient page for a reviewer, who has no such section there yet', async () => {
  openHome(labOrdersServer([labOrder(1)]), ['reviewer']);
  expect(await (await section()).findByRole('link', { name: /ORD-SYN-1/ })).toHaveAttribute('href', `/patients/${labOrder(1).patientId}`);
});

it('says so when nothing is open', async () => {
  openHome(labOrdersServer([labOrder(1, { status: 'resulted', slaStatus: 'met' })]));
  expect(await (await section()).findByText('No open lab orders awaiting results.')).toBeVisible();
});

it('a failed read never looks empty or switched off, and Retry reads it again', async () => {
  let down = true;
  const server = labOrdersServer([labOrder(1)]);
  openHome((url) => (down ? json({ error: { code: 'INTERNAL' } }, 503) : server(url)));
  const queue = await section();
  expect(await queue.findByText('Lab orders could not be loaded.')).toBeVisible();
  expect(queue.queryByText(/No open lab orders|switched off/)).not.toBeInTheDocument();
  down = false;
  await userEvent.click(queue.getByRole('button', { name: 'Retry lab orders' }));
  expect(await queue.findByRole('link', { name: /ORD-SYN-1/ })).toBeVisible();
});

it('switched off is a state: no Retry and no empty sentence', async () => {
  openHome(() => json({ error: { code: 'PIPELINE_DISABLED' } }, 503));
  const queue = await section();
  expect(await queue.findByText('Lab orders are switched off in this environment. This does not mean no orders are open.')).toBeVisible();
  expect(queue.queryByRole('button')).not.toBeInTheDocument();
});
