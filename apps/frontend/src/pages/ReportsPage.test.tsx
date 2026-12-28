import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@telesphoros/shared-types';
import { API, RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';
import { downloadReport } from '@/lib/ownedStorageApi';
vi.mock('@/lib/storageMode', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storageMode')>()), ownedStorageMode: () => true }));
vi.mock('@/lib/ownedStorageApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/ownedStorageApi')>()), downloadReport: vi.fn(async () => undefined) }));
beforeEach(() => vi.mocked(downloadReport).mockReset());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const p1 = '11111111-1111-4111-8111-111111111111',
  p2 = '22222222-2222-4222-8222-222222222222';
const date = '2026-10-12T00:00:00Z';
const row = (patientId = p1, fileUploaded = true) => ({
  id: '33333333-3333-4333-8333-333333333333',
  patientId,
  type: 'structured',
  filename: 'synthetic.json',
  sizeBytes: 8,
  status: 'received',
  fileUploaded,
  contentType: fileUploaded ? 'application/json' : null,
  sha256: fileUploaded ? 'a'.repeat(64) : null,
  createdAt: date,
  updatedAt: date,
});
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
function fetcher(
  roles: Role[],
  reports: (url: URL) => Promise<Response> = async (url) =>
    json({ data: [row(url.searchParams.get('patientId') || p1)], meta: { page: Number(url.searchParams.get('page')), pageSize: 20, total: 21, totalPages: 2 } }),
  // The stage count pages the same list at 100 a page; by default it finds nothing to count.
  stages: (url: URL) => Promise<Response> = async (url) => json({ data: [], meta: { page: Number(url.searchParams.get('page')), pageSize: 100, total: 0, totalPages: 0 } }),
) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/me')) return json({ roles });
    if (url.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (url.pathname.endsWith('/followups')) return json({ currentActor: p1, items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (url.pathname.endsWith('/patients'))
      return json({ data: [p1, p2].map((id, i) => ({ id, label: `SYN-${i + 1}`, createdAt: date, updatedAt: date })), meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 } });
    if (url.searchParams.get('pageSize') === '100') return stages(url);
    return reports(url);
  });
}
const heading = () => screen.findByRole('heading', { level: 1, name: 'Reports' });
describe('reports page with real auth and route guards', () => {
  // Spec 066 CW-D6: the side menu's Recents list is gone, so this page does what it did.
  it('lists the newest reports first', async () => {
    const api = fetcher(['clinician']);
    renderApp('/reports', { signedInAs: ['clinician'], fetchImpl: api });
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    expect(api).toHaveBeenCalledWith(`${API}/api/v1/reports?page=1&pageSize=20&order=desc`, expect.anything());
  });
  it('removes a report whose file never arrived, after a second press, and reads the list again', async () => {
    let removed = false;
    const unfinished = row(p1, false);
    const read = fetcher(['clinician'], async () =>
      json({ data: removed ? [] : [unfinished], meta: { page: 1, pageSize: 20, total: removed ? 0 : 1, totalPages: removed ? 0 : 1 } }),
    );
    const api = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === `/api/v1/reports/${unfinished.id}`) {
        if (init?.method !== 'DELETE') return json(unfinished);
        removed = true;
        return new Response(null, { status: 204 });
      }
      return read(input, init);
    });
    renderApp('/reports', { signedInAs: ['clinician'], fetchImpl: api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    await user.click(await screen.findByRole('button', { name: 'Remove unfinished upload synthetic.json' }));
    expect(removed).toBe(false);
    await user.click(within(screen.getByRole('group', { name: 'Remove unfinished upload synthetic.json?' })).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('No reports found for this selection.')).toBeVisible();
    expect(removed).toBe(true);
    expect(screen.getByRole('heading', { name: 'Report records' })).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Report details' })).not.toBeInTheDocument();
  });
  it('offers Remove for no stored report, and to no role that cannot remove one', async () => {
    const stored = renderApp('/reports', { signedInAs: ['clinician'], fetchImpl: fetcher(['clinician']) });
    await userEvent.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    expect(await screen.findByRole('region', { name: 'Report details' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
    stored.unmount();
    renderApp('/reports', {
      signedInAs: ['reader'],
      fetchImpl: fetcher(['reader'], async () => json({ data: [row(p1, false)], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } })),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    expect(await screen.findByRole('region', { name: 'Report details' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });
  it('connects a stored fixture to an explicitly fixed synthetic result without processing requests', async () => {
    vi.stubEnv('VITE_SYNTHETIC_PGX_DEMO', 'true');
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    const stored = {
      ...row(),
      type: 'lab-pdf',
      filename: 'renamed-example.pdf',
      contentType: 'application/pdf',
      sha256: 'fd2b6475143803a2add6446de753cbbe61879b567fa016b10434d7b5d38aac14',
    };
    const api = fetcher(['clinician'], async () => json({ data: [stored], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } }));
    renderApp('/reports', { signedInAs: ['clinician'], fetchImpl: api });
    await heading();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Open renamed-example.pdf' }));
    const before = api.mock.calls.length;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show fixed sample result' }));
    expect(screen.getByRole('heading', { name: 'Sample result' })).toBeVisible();
    expect(screen.getByText('Q intermediate.')).toBeVisible();
    expect(screen.getByText('Fixed synthetic data. No reader, rules engine or model has run on this upload.')).toBeVisible();
    expect(api).toHaveBeenCalledTimes(before);
  });

  // An administrator is not listed: administration is not clinical access, so the page refuses them (see the test of that name below).
  it.each([['clinician'], ['reviewer'], ['reader']] as Role[][])(
    'keeps chat navigation separate and opens role-aware report details in a drawer for %j',
    async (...roles: Role[]) => {
      vi.stubGlobal('location', { hostname: '127.0.0.1' });
      const { container } = renderApp('/reports', { signedInAs: roles, fetchImpl: fetcher(roles) });
      await heading();
      expect(screen.queryByRole('dialog', { name: 'Report history' })).not.toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Report details' })).not.toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: 'Sample question' })).not.toBeInTheDocument();
      const attach = within(screen.getByRole('main')).queryByRole('link', { name: 'Attach a report' });
      expect(Boolean(attach)).toBe(roles.includes('clinician'));
      // Spec 052 RC-2: attaching is a page of its own, not the chat.
      if (attach) expect(attach).toHaveAttribute('href', '/reports/upload');
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
      const drawer = screen.getByRole('dialog', { name: 'Report details' });
      expect(within(drawer).getByRole('heading', { name: 'Report details' })).toHaveFocus();
      expect(within(drawer).getByText('Yes — server verified')).toBeVisible();
      expect(Boolean(within(drawer).queryByRole('button', { name: 'Download synthetic.json' }))).toBe(roles.some((role) => ['clinician', 'reviewer'].includes(role)));
      expect(await axe(container)).toHaveNoViolations();
    },
  );
  it('redirects an anonymous visitor and preserves the return path', async () => {
    const { client } = renderApp('/reports');
    await screen.findByRole('heading', { name: 'Sign in' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }));
    expect(client.signIn).toHaveBeenCalledWith('/reports');
  });
  it.each([['reviewer'], ['reader'], ['clinician'], ['admin', 'clinician'], ['reviewer', 'clinician']] as Role[][])(
    'uses additive roles %j without adding a role preview control',
    async (...roles: Role[]) => {
      renderApp('/reports', { signedInAs: roles, fetchImpl: fetcher(roles) });
      await heading();
      await screen.findByRole('button', { name: 'Open synthetic.json' });
      expect(Boolean(within(screen.getByRole('main')).queryByRole('link', { name: 'Attach a report' }))).toBe(roles.some((role) => ['clinician'].includes(role)));
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Open synthetic.json' }));
      expect(Boolean(screen.queryByRole('button', { name: 'Download synthetic.json' }))).toBe(roles.some((role) => ['clinician', 'reviewer'].includes(role)));
      expect(screen.queryByLabelText('Preview roles')).not.toBeInTheDocument();
    },
  );
  it('refuses an administrator who holds no clinical role (administration is not clinical access)', async () => {
    renderApp('/reports', { signedInAs: ['admin'], fetchImpl: fetcher(['admin']) });
    expect(await screen.findByRole('heading', { level: 1, name: 'You do not have access to this page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open synthetic.json' })).not.toBeInTheDocument();
  });
  it('keeps upload verification separate from received status, with keyboard-accessible details', async () => {
    const { container } = renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: fetcher(['reviewer']) });
    await heading();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    const detail = within(screen.getByRole('region', { name: 'Report details' }));
    expect(detail.getByText('received')).toBeInTheDocument();
    expect(detail.getByText('Yes — server verified')).toBeInTheDocument();
    expect(detail.getByText(/does not establish capture acceptance/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
  it('clears selection while changing page/patient and ignores an old late response', async () => {
    let finish: (value: Response) => void = () => {};
    let pageTwoRead = false;
    const api = fetcher(['reviewer'], async (url) => {
      if (url.searchParams.get('page') === '2') {
        pageTwoRead = true;
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }
      return json({ data: [row(url.searchParams.get('patientId') || p1)], meta: { page: 1, pageSize: 20, total: 21, totalPages: 2 } });
    });
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    await heading();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    await user.click(screen.getByRole('button', { name: 'Next report page' }));
    await waitFor(() => expect(pageTwoRead).toBe(true));
    expect(screen.queryByText('Yes — server verified')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by patient'), p2);
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    finish(json({ data: [row(p1, false)], meta: { page: 2, pageSize: 20, total: 21, totalPages: 2 } }));
    await waitFor(() => expect(api).toHaveBeenCalledWith(`${API}/api/v1/reports?page=1&pageSize=20&patientId=${p2}&order=desc`, expect.anything()));
    expect(screen.queryByText('Not complete')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Report details' })).not.toBeInTheDocument();
  });
  it('sanitizes errors, offers retry and handles an empty result', async () => {
    let attempts = 0;
    renderApp('/reports', {
      signedInAs: ['reviewer'],
      fetchImpl: fetcher(['reviewer'], async () =>
        ++attempts === 1 ? json({ message: 'do-not-display' }, 503) : json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } }),
      ),
    });
    await heading();
    expect(await screen.findByRole('alert')).toHaveTextContent('Reports could not be loaded');
    expect(screen.queryByText('do-not-display')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry loading reports' }));
    expect(await screen.findByText('No reports found for this selection.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Report records' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Next report page' })).toHaveAttribute('aria-disabled', 'true');
  });
  it('keeps page controls mounted and focused through slow reads and refusal without stale rows', async () => {
    let finish: (value: Response) => void = () => {};
    const api = fetcher(['reviewer'], async (url) =>
      url.searchParams.get('page') === '2'
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : json({ data: [row()], meta: { page: 1, pageSize: 20, total: 21, totalPages: 2 } }),
    );
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    await heading();
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    const user = userEvent.setup(),
      next = screen.getByRole('button', { name: 'Next report page' });
    await user.click(next);
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('region', { name: 'Report records table' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Loading reports…')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button', { name: 'Open synthetic.json' })).not.toBeInTheDocument();
    await user.click(next); // In-flight controls cannot launch a duplicate request.
    expect(api.mock.calls.filter(([url]) => String(url).includes('/reports?page=2'))).toHaveLength(1);
    finish(json({ message: 'do-not-display' }, 503));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Next report page' })).toBe(next);
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Report page unavailable.')).toBeInTheDocument();
  });
  it('retries the page that failed, not the first page', async () => {
    let pageTwoReads = 0;
    const api = fetcher(['reviewer'], async (url) =>
      url.searchParams.get('page') === '2'
        ? ++pageTwoReads === 1
          ? json({ message: 'do-not-display' }, 503)
          : json({ data: [row()], meta: { page: 2, pageSize: 20, total: 21, totalPages: 2 } })
        : json({ data: [row()], meta: { page: 1, pageSize: 20, total: 21, totalPages: 2 } }),
    );
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    await heading();
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Next report page' }));
    await user.click(await screen.findByRole('button', { name: 'Retry loading reports' }));
    await waitFor(() => expect(pageTwoReads).toBe(2));
    expect(api.mock.calls.filter(([url]) => String(url).includes('/reports?page=1&pageSize=20'))).toHaveLength(1);
  });
  it('focuses selected details, exposes technical fields on request and returns to the same report', async () => {
    renderApp('/reports', { signedInAs: ['reader'], fetchImpl: fetcher(['reader']) });
    await heading();
    const user = userEvent.setup(),
      trigger = await screen.findByRole('button', { name: 'Open synthetic.json' });
    await user.click(trigger);
    expect(screen.getByRole('heading', { name: 'Report details' })).toHaveFocus();
    const disclosure = screen.getByText('Technical details').closest('details')!;
    expect(disclosure).not.toHaveAttribute('open');
    await user.click(screen.getByText('Technical details'));
    expect(disclosure).toHaveAttribute('open');
    await user.click(screen.getByRole('button', { name: 'Back to reports' }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByText('Yes — server verified')).not.toBeInTheDocument();
  });
  it('clears a patient filter during a slow read without losing focus or restoring a late result', async () => {
    let finish: (value: Response) => void = () => {};
    const api = fetcher(['reader'], async (url) =>
      url.searchParams.has('patientId')
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : json({ data: [row()], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } }),
    );
    const { container } = renderApp('/reports', { signedInAs: ['reader'], fetchImpl: api });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    await user.selectOptions(screen.getByLabelText('Filter by patient'), p2);
    const table = screen.getByRole('region', { name: 'Report records table' });
    expect(table).toHaveAttribute('aria-busy', 'true');
    expect(within(table).queryByRole('button')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: 'Clear patient filter' }));
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    expect(screen.getByRole('heading', { name: 'Report records' })).toHaveFocus();
    expect(screen.getByLabelText('Filter by patient')).toHaveValue('');
    expect(table).toHaveAttribute('aria-busy', 'false');
    finish(json({ data: [row(p2, false)], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } }));
    await waitFor(() => expect(api.mock.calls.filter(([url]) => String(url).includes('/reports?') && String(url).includes('pageSize=20'))).toHaveLength(3));
    expect(screen.queryByText('Not complete')).not.toBeInTheDocument();
  });
  it.each([
    [['reader'], false],
    [['reviewer'], false],
    [['clinician'], true],
    [['admin', 'clinician'], true],
  ] as [Role[], boolean][])('offers empty-state upload only for an existing writer role: %j', async (roles, allowed) => {
    renderApp('/reports', { signedInAs: roles, fetchImpl: fetcher(roles, async () => json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } })) });
    await screen.findByText('No reports found for this selection.');
    const first = screen.queryByRole('link', { name: 'Attach the first report' });
    expect(Boolean(first)).toBe(allowed);
    if (first) expect(first).toHaveAttribute('href', '/reports/upload');
  });
  it('returns an emptied later page to page one while retaining the patient filter', async () => {
    const api = fetcher(['reviewer'], async (url) =>
      json({ data: url.searchParams.get('page') === '2' ? [] : [row(p2)], meta: { page: Number(url.searchParams.get('page')), pageSize: 20, total: 21, totalPages: 2 } }),
    );
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    await user.selectOptions(screen.getByLabelText('Filter by patient'), p2);
    await user.click(screen.getByRole('button', { name: 'Next report page' }));
    await user.click(await screen.findByRole('button', { name: 'Go to first page' }));
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    expect(screen.getByRole('heading', { name: 'Report records' })).toHaveFocus();
    expect(screen.getByLabelText('Filter by patient')).toHaveValue(p2);
    expect(api).toHaveBeenLastCalledWith(`${API}/api/v1/reports?page=1&pageSize=20&patientId=${p2}&order=desc`, expect.anything());
  });
  it('keeps a download focused while busy, refuses duplicate activation and safely allows retry', async () => {
    let finish: (error: Error) => void = () => {};
    vi.mocked(downloadReport).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          finish = reject;
        }),
    );
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: fetcher(['reviewer']) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    const button = screen.getByRole('button', { name: 'Download synthetic.json' });
    await user.click(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveTextContent('Verifying download');
    await user.click(button);
    expect(downloadReport).toHaveBeenCalledTimes(1);
    finish(new Error('signed-link-and-payload-must-not-render'));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be verified');
    expect(screen.queryByText('signed-link-and-payload-must-not-render')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'false');
    await user.click(button);
    await waitFor(() => expect(downloadReport).toHaveBeenCalledTimes(2));
    expect(downloadReport).toHaveBeenLastCalledWith(expect.any(Function), row().id, row().filename, row().sizeBytes, row().sha256);
  });
  it('does not offer a download for incomplete uploads, and patient-option failure does not hide reports', async () => {
    const api = fetcher(['clinician'], async () => json({ data: [row(p1, false)], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } }));
    const fetchImpl: typeof fetch = async (input, init) => (String(input).includes('/patients') ? json({ message: 'private' }, 503) : api(input, init));
    renderApp('/reports', { signedInAs: ['clinician'], fetchImpl });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    expect(screen.queryByRole('button', { name: 'Download synthetic.json' })).not.toBeInTheDocument();
    expect(screen.getByText('No — not complete')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to reports' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Reports remain available');
    expect(screen.getByRole('button', { name: 'Open synthetic.json' })).toBeInTheDocument();
    expect(downloadReport).not.toHaveBeenCalled();
  });
});

describe('dashboard presentation', () => {
  it('shows the patient on each row only while the list is not filtered to one patient', async () => {
    renderApp('/reports', { signedInAs: ['reader'], fetchImpl: fetcher(['reader']) });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    const table = screen.getByRole('region', { name: 'Report records table' });
    expect(within(table).getByText('SYN-1')).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Report / patient' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by patient'), p2);
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    expect(within(table).queryByText('SYN-2')).not.toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Report' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear patient filter' }));
    await within(table).findByText('SYN-1');
  });

  it.each([
    [true, 'Upload verified'],
    [false, 'Upload not complete'],
  ] as const)('leads the details panel with the upload state (uploaded: %s) and hides its icon from assistive technology', async (uploaded, title) => {
    const api = fetcher(['clinician'], async () => json({ data: [row(p1, uploaded)], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } }));
    renderApp('/reports', { signedInAs: ['clinician'], fetchImpl: api });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
    const detail = within(screen.getByRole('region', { name: 'Report details' }));
    const state = detail.getByRole('heading', { name: title });
    expect(state.compareDocumentPosition(detail.getByText('Record status')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(state.parentElement!.previousElementSibling).toHaveAttribute('aria-hidden', 'true');
    expect(Boolean(detail.queryByRole('button', { name: 'Download synthetic.json' }))).toBe(uploaded);
  });

  it('keeps patient-option paging reachable by the same names in its quieter form', async () => {
    const api = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/me')) return json({ roles: ['reader'] });
      if (url.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
      if (url.pathname.endsWith('/patients'))
        return json({ data: [{ id: p1, label: 'SYN-1', createdAt: date, updatedAt: date }], meta: { page: 1, pageSize: 20, total: 21, totalPages: 2 } });
      return json({ data: [row()], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } });
    });
    renderApp('/reports', { signedInAs: ['reader'], fetchImpl: api });
    expect(await screen.findByText('Patient options: page 1 of 2.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next patient page' })).toHaveAttribute('aria-disabled', 'false');
    expect(screen.getByRole('button', { name: 'Previous patient page' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Refresh patient options' })).toBeInTheDocument();
  });
});

it('filters only loaded records, clears stale details and restores records without another request', async () => {
  const api = vi.fn<typeof fetch>(async (input) =>
    String(input).endsWith('/me/recovery-scope')
      ? json({ recoveryScope: RECOVERY_SCOPE })
      : String(input).includes('/me')
        ? json({ roles: ['clinician'] })
        : String(input).includes('/patients')
          ? json({ data: [{ id: p1, label: 'SYN-1' }], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } })
          : json({ data: [row(), { ...row(p1, false), id: p2, filename: 'pending.json' }], meta: { page: 1, pageSize: 20, total: 40, totalPages: 2 } }),
  );
  renderApp('/reports', { signedInAs: ['clinician'], fetchImpl: api });
  await heading();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Open synthetic.json' }));
  await user.click(screen.getByRole('button', { name: 'Back to reports' }));
  await user.click(screen.getByText('Search and filter this page'));
  const calls = api.mock.calls.length;
  await user.type(screen.getByLabelText('Filename on this page'), 'PENDING');
  expect(screen.queryByRole('button', { name: 'Open synthetic.json' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open pending.json' })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: 'Report details' })).not.toBeInTheDocument();
  expect(screen.getByText('1 of 2 records on this page.')).toBeVisible();
  await user.selectOptions(screen.getByLabelText('Storage upload'), 'verified');
  expect(screen.getByRole('heading', { name: 'No matches on this page' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Show all records on this page' }));
  expect(screen.getByRole('button', { name: 'Open synthetic.json' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open pending.json' })).toBeVisible();
  expect(screen.getByLabelText('Filename on this page')).toHaveFocus();
  expect(api.mock.calls.length).toBe(calls);
  await user.type(screen.getByLabelText('Filename on this page'), 'pending');
  await user.click(screen.getByRole('button', { name: 'Next report page' }));
  await waitFor(() => expect(screen.getByLabelText('Filename on this page')).toHaveValue(''));
  expect(screen.getByLabelText('Storage upload')).toHaveValue('all');
});

describe('report stages', () => {
  const stageRows = (patientId = p1) => [
    { ...row(patientId, false), status: 'received' },
    { ...row(patientId, true), status: 'processed' },
    { ...row(patientId, true), status: 'received' },
    { ...row(patientId, true), status: 'failed' },
  ];
  const stagePage = (rows: unknown[]) => async (url: URL) =>
    json({ data: rows, meta: { page: Number(url.searchParams.get('page')), pageSize: 100, total: rows.length, totalPages: rows.length ? 1 : 0 } });
  const stageCalls = (api: ReturnType<typeof fetcher>) => api.mock.calls.map(([url]) => new URL(String(url))).filter((url) => url.searchParams.get('pageSize') === '100');
  const stageValue = (label: string) => within(screen.getByRole('region', { name: 'Report stages' })).getByText(label).nextElementSibling;

  it('counts Registered, File uploaded and Read for the filter, with Failed as a word beside them', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    const api = fetcher(['reviewer'], undefined, stagePage(stageRows()));
    const { container } = renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    await heading();
    const stages = await screen.findByRole('region', { name: 'Report stages' });
    await within(stages).findByText('Registered');
    expect(stageValue('Registered')).toHaveTextContent('4 100%');
    expect(stageValue('File uploaded')).toHaveTextContent('3 75%');
    expect(stageValue('Read')).toHaveTextContent('1 25%');
    expect(within(stages).getByText('Failed').parentElement).toHaveTextContent('Failed 1');
    expect(within(stages).getByText(/not clinical review/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('recounts when the patient filter changes or Refresh is pressed, not when the table pages', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    const api = fetcher(['reviewer'], undefined, async (url) => stagePage(stageRows(url.searchParams.get('patientId') || p1))(url));
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'Open synthetic.json' });
    await waitFor(() => expect(stageCalls(api)).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Next report page' }));
    await waitFor(() => expect(api.mock.calls.some(([url]) => String(url).includes('page=2&pageSize=20'))).toBe(true));
    expect(stageCalls(api)).toHaveLength(1);
    await user.selectOptions(await screen.findByLabelText('Filter by patient'), p2);
    await waitFor(() => expect(stageCalls(api)).toHaveLength(2));
    expect(stageCalls(api)[1].searchParams.get('patientId')).toBe(p2);
    await user.click(screen.getByRole('button', { name: 'Refresh reports' }));
    await waitFor(() => expect(stageCalls(api)).toHaveLength(3));
  });

  it('marks Refresh unavailable while the reports load, keeps it focusable and ignores another press', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    const api = fetcher(['reviewer'], () => new Promise<Response>(() => {}), stagePage(stageRows()));
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    await heading();
    const listCalls = () => api.mock.calls.filter(([url]) => new URL(String(url)).searchParams.get('pageSize') === '20' && String(url).includes('/reports?'));
    await waitFor(() => expect(listCalls()).toHaveLength(1));
    await waitFor(() => expect(stageCalls(api)).toHaveLength(1));
    const refresh = screen.getByRole('button', { name: 'Refresh reports' });
    expect(refresh).toHaveAttribute('aria-disabled', 'true');
    // Only a real browser drops focus from a disabled button, so the nightly storage-e2e suite checks focus; here the native attribute must be absent.
    expect(refresh).not.toHaveAttribute('disabled');
    await userEvent.setup().click(refresh);
    expect(listCalls()).toHaveLength(1);
    expect(stageCalls(api)).toHaveLength(1);
  });

  it('says when a count fails, without the server message, and retries on request', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    let attempts = 0;
    const api = fetcher(['reviewer'], undefined, async (url) => (++attempts === 1 ? json({ message: 'do-not-display' }, 503) : stagePage(stageRows())(url)));
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: api });
    const stages = await screen.findByRole('region', { name: 'Report stages' });
    expect(await within(stages).findByRole('alert')).toHaveTextContent('Report stages could not be counted');
    expect(screen.queryByText('do-not-display')).not.toBeInTheDocument();
    await userEvent.setup().click(within(stages).getByRole('button', { name: 'Retry count' }));
    await within(stages).findByText('Registered');
    expect(stageValue('Registered')).toHaveTextContent('4 100%');
  });

  it('says there is nothing to count rather than drawing an empty funnel', async () => {
    vi.stubGlobal('location', { hostname: '127.0.0.1' });
    renderApp('/reports', { signedInAs: ['reviewer'], fetchImpl: fetcher(['reviewer']) });
    const stages = await screen.findByRole('region', { name: 'Report stages' });
    expect(await within(stages).findByText('No reports to count yet.')).toBeInTheDocument();
    expect(stages.querySelector('svg')).toBeNull();
  });
});
