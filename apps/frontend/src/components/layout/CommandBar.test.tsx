import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { evaluationSummaryDtoSchema, followupListSchema, type Role } from '@telesphoros/shared-types';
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
    await screen.findByRole('button', { name: /^Account, / });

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
    await screen.findByRole('button', { name: /^Account, / });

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
    await screen.findByRole('button', { name: /^Account, / });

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

  it('jumps from a matching Help article directly to Help with that article open (spec 053 C1b)', async () => {
    const user = userEvent.setup();
    openApp(['clinician']);
    await screen.findByRole('button', { name: /^Account, / });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Quick jump' }), 'held result');
    const article = await within(dialog).findByRole('option', { name: 'What a held result means' });
    await user.click(article);

    const page = await screen.findByRole('main');
    expect(await within(page).findByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
    expect(await within(page).findByRole('article', { name: 'From: What a held result means' })).toBeVisible();
  });

  it('shows Your open work before anything is typed: overdue follow-ups assigned to me and held results, each jumping straight to its item', async () => {
    const user = userEvent.setup();
    const overdue = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0',
      threadId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb0',
      patientId: PATIENT.id,
      patientLabel: 'SYN-404',
      medicationId: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd0',
      medicationName: 'drug0',
      decisionId: null,
      version: 1,
      action: 'schedule',
      assessment: null,
      note: 'Synthetic reminder.',
      noteRedacted: false,
      next: { date: '2026-11-01', timezone: 'America/Puerto_Rico', assignee: 'person-1' },
      createdAt: '2026-11-01T12:00:00.000Z',
      createdBy: 'person-1',
      current: true,
      dueState: 'overdue',
      needsReassignment: false,
    };
    const held = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee0',
      reportId: 'ffffffff-ffff-4fff-8fff-fffffffffff0',
      patientId: PATIENT.id,
      captureId: null,
      acceptance: null,
      // Evaluated, with one drug held: the case that `disposition=held` misses.
      disposition: 'evaluated',
      holdCode: null,
      hold: null,
      knowledgeSetId: 'ks-1',
      engineVersion: '1',
      scope: null,
      clinicalUse: 'not-approved',
      state: 'active',
      supersededBy: null,
      results: [
        {
          id: '99999999-9999-4999-8999-999999999990',
          ordinal: 0,
          drug: 'drugz',
          genes: ['GENEA'],
          outcome: 'held',
          reasonCode: 'gene-absent',
          strength: null,
          citation: null,
          recommendationText: null,
          implication: null,
          geneEvidence: null,
        },
      ],
      geneStates: [],
      corrections: [],
      current: true,
      advisory: { activeDisputes: 0, patientLink: 'verified' },
      actionable: false,
      createdAt: '2026-11-01T12:00:00.000Z',
    };
    expect(() =>
      followupListSchema.parse({ currentActor: 'person-1', items: [overdue], page: 1, hasMore: false, counts: { overdue: 1, today: 0, upcoming: 0, unassigned: 0 } }),
    ).not.toThrow();
    expect(() => evaluationSummaryDtoSchema.parse(held)).not.toThrow();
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
      if (url.pathname === '/api/v1/followups')
        return json({ currentActor: 'person-1', items: [overdue], page: 1, hasMore: false, counts: { overdue: 1, today: 0, upcoming: 0, unassigned: 0 } });
      if (url.pathname === '/api/v1/evaluations' && url.searchParams.get('held') === 'true') return json({ data: [held], meta: { page: 1, pageSize: 5, total: 1, totalPages: 1 } });
      return json({ roles: ['clinician'] });
    });
    renderApp('/settings', { signedInAs: ['clinician'], fetchImpl });
    await screen.findByRole('button', { name: /^Account, / });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    expect(await within(dialog).findByText('1 overdue follow-up assigned to you · 1 report with held results')).toBeVisible();
    expect(within(dialog).getByRole('option', { name: 'Held result: SYN-404' })).toBeVisible();
    const item = await within(dialog).findByRole('option', { name: 'Overdue follow-up: SYN-404 · drug0' });
    await user.click(item);
    expect(await screen.findByRole('heading', { level: 1, name: 'SYN-404' })).toBeVisible();
  });

  it('shows no open-work group once a query is typed, and an admin makes no open-work read at all', async () => {
    const user = userEvent.setup();
    const { fetchImpl } = openApp(['admin'], '/usage');
    await screen.findByRole('button', { name: /^Account, / });

    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Quick jump' }), 'SYN-404');
    await waitFor(() => expect(within(dialog).getByText('No matching pages, patients, or Help articles.')).toBeVisible());
    expect(within(dialog).queryByText(/Your open work/)).toBeNull();
    expect(fetchImpl.mock.calls.some(([input]) => String(input).includes('/api/v1/followups') || String(input).includes('/api/v1/evaluations'))).toBe(false);
  });

  // Spec 066 CW-D6: the side menu no longer lists Quick jump. A person without a keyboard still reaches it, from the account menu.
  it('opens from the account menu by pointer, closes that menu, and returns focus to the account button', async () => {
    const user = userEvent.setup();
    openApp(['clinician']);
    const account = await screen.findByRole('button', { name: 'Account, clinician' });
    expect(screen.queryByRole('button', { name: /Quick jump/ })).not.toBeInTheDocument();
    await user.click(account);
    await user.click(screen.getByRole('button', { name: /Quick jump/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Quick jump' });
    expect(within(dialog).getByRole('combobox', { name: 'Quick jump' })).toHaveFocus();
    expect(account).toHaveAttribute('aria-expanded', 'false');
    await user.click(within(dialog).getByRole('button', { name: 'Close quick jump' }));
    expect(account).toHaveFocus();
  });
});
