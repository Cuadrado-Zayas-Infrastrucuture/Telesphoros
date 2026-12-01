import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Role } from '@telesphoros/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

const PATIENT = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', label: 'SYN-404', createdAt: '2026-10-28T12:00:00.000Z', updatedAt: '2026-10-28T12:00:00.000Z', mergedInto: null };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

function openApp(roles: Role[], path = '/settings') {
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), 'http://synthetic');
    if (url.pathname === `/api/v1/patients/${PATIENT.id}`) return json(PATIENT);
    if (url.pathname === `/api/v1/patients/${PATIENT.id}/demographics`) {
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'm', details: [{ field: 'request', message: 'm', reason: 'no-demographics' }] } }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.pathname === '/api/v1/patients') {
      const search = url.searchParams.get('labelContains');
      const data = search && PATIENT.label.toLowerCase().includes(search.toLowerCase()) ? [PATIENT] : [];
      return json({ data, meta: { page: 1, pageSize: 20, total: data.length, totalPages: data.length ? 1 : 0 } });
    }
    if (url.pathname.includes('/api/v1/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    if (url.pathname.endsWith('/api/v1/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    return json({ roles });
  });
  const view = renderApp(path, { signedInAs: roles, fetchImpl });
  return { ...view, fetchImpl };
}

afterEach(() => vi.restoreAllMocks());

describe('CommandBar (⌘K / Ctrl+K, Slice 2)', () => {
  it('opens on Ctrl+K, searches patients for a clinician, and navigates directly to the chosen patient', async () => {
    const user = userEvent.setup();
    const { container } = openApp(['clinician']);
    await screen.findByRole('button', { name: /Quick jump/ });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    const box = within(dialog).getByRole('combobox', { name: 'Quick jump' });
    expect(box).toHaveFocus();
    expect(within(dialog).getByRole('option', { name: 'Attach a report' })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();

    await user.type(box, 'SYN-404');
    const match = await within(dialog).findByRole('option', { name: 'SYN-404' });
    await user.click(match);
    expect(await screen.findByRole('heading', { level: 1, name: 'SYN-404' })).toBeVisible();
  });

  it('respects role isolation: an admin sees Usage and Settings, no clinical actions, and triggers zero patient API requests', async () => {
    const user = userEvent.setup();
    const { fetchImpl } = openApp(['admin'], '/usage');
    await screen.findByRole('button', { name: /Quick jump/ });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    expect(within(dialog).getByRole('option', { name: 'Usage' })).toBeVisible();
    expect(within(dialog).getByRole('option', { name: 'Settings' })).toBeVisible();
    expect(within(dialog).queryByRole('option', { name: 'Attach a report' })).toBeNull();
    expect(within(dialog).queryByRole('option', { name: 'Patients' })).toBeNull();

    await user.type(within(dialog).getByRole('combobox', { name: 'Quick jump' }), 'SYN-404');
    await waitFor(() => expect(within(dialog).getByText('No matching pages, patients, or Help articles.')).toBeVisible());
    expect(fetchImpl.mock.calls.some(([input]) => String(input).includes('/api/v1/patients'))).toBe(false);
  });

  it('refuses clinical patient questions and never answers them', async () => {
    const user = userEvent.setup();
    openApp(['clinician']);
    await screen.findByRole('button', { name: /Quick jump/ });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    const box = within(dialog).getByRole('combobox', { name: 'Quick jump' });
    await user.type(box, 'can my patient take clopidogrel');
    expect(within(dialog).getByText('Quick jump navigates the app and Help articles only. It does not answer clinical questions about a patient.')).toBeVisible();
    expect(within(dialog).queryAllByRole('option')).toHaveLength(0);

    await user.clear(box);
    await user.type(box, 'What dose should SYN-404 take?');
    expect(within(dialog).getByText('Quick jump navigates the app and Help articles only. It does not answer clinical questions about a patient.')).toBeVisible();
    expect(within(dialog).queryAllByRole('option')).toHaveLength(0);
  });

  it('jumps from a matching Help article directly to AI assistance with that article open (spec 053 C1b)', async () => {
    const user = userEvent.setup();
    openApp(['clinician']);
    await screen.findByRole('button', { name: /Quick jump/ });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Quick jump' }), 'held result');
    const article = await within(dialog).findByRole('option', { name: 'What a held result means' });
    await user.click(article);

    const page = await screen.findByRole('main');
    expect(await within(page).findByRole('heading', { level: 1, name: 'AI assistance' })).toBeVisible();
    expect(await within(page).findByRole('article', { name: 'From: What a held result means' })).toBeVisible();
  });
});
