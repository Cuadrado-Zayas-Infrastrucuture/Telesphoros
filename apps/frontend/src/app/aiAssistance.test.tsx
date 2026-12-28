import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { Role } from '@telesphoros/shared-types';
import { HELP_EN } from '@telesphoros/help-content';
import { requestOpenHelp } from '@/lib/helpEvents';
import { HELP_WORDS } from '@/lib/helpWords';
import { preferenceStorage } from '@/lib/storageConsent';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// Spec 053 slice C1b in the whole app: the sidebar's Help opens the page for the page the person is on, an article asked for opens it
// at that article, and nothing typed is stored or put in the address; a refused question is not sent anywhere either. Carried over from
// the drawer's cases (spec 053 C1, UI slice 3).
const titleOf = (id: string) => HELP_EN.articles.find((item) => item.id === id)!.title;
const EMPTY_COUNTS = { overdue: 0, today: 0, upcoming: 0, unassigned: 0 };
const EMPTY_PAGE = { data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The sidebar's navigation, once sign-in has finished: before that, the signed-out header has its own "Primary" navigation (as WorkspaceSidebar.test). */
async function sidebarNav() {
  await screen.findByRole('button', { name: /^(Collapse|Expand) sidebar$/ });
  return within(screen.getByRole('navigation', { name: 'Primary' }));
}

function openApp(path: string, roles: Role[]) {
  const fetchImpl = vi.fn<typeof fetch>(async (url) => {
    const at = new URL(String(url), 'http://synthetic');
    if (at.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (at.pathname === '/api/v1/followups') return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: EMPTY_COUNTS });
    // The worklist's and the sidebar's reads; anything else, the sign-in's /me included, answers with the roles.
    if (at.pathname === '/api/v1/evaluations' || at.pathname.includes('/patients') || at.pathname.includes('/reports')) return json(EMPTY_PAGE);
    return json({ roles });
  });
  const view = renderApp(path, { signedInAs: roles, fetchImpl });
  return { ...view, fetchImpl, at: () => view.router.state.location };
}

afterEach(() => {
  window.localStorage.clear();
  preferenceStorage.choose(true);
  vi.restoreAllMocks();
});

it('opens from the sidebar as a page for the page the person is on, and goes back to it', async () => {
  const { at } = openApp('/reports', ['clinician']);
  const link = (await sidebarNav()).getByRole('link', { name: HELP_WORDS.button });
  expect(link).toHaveAttribute('href', '/assistant');
  await userEvent.click(link);
  expect(await screen.findByRole('heading', { level: 1, name: HELP_WORDS.title })).toBeVisible();
  expect(at().pathname).toBe('/assistant');
  // The suggestions are the Reports page's, and the page it came from is not in the address.
  expect(screen.getByRole('button', { name: 'How do I attach a report?' })).toBeVisible();
  expect(at().search).toBe('');
  expect(at().hash).toBe('');
  await userEvent.click(screen.getByRole('link', { name: HELP_WORDS.backTo('Reports') }));
  expect(at().pathname).toBe('/reports');
});

it('sends only a product question to the help lane, nothing for a refused question, and stores nothing (spec 053 section 4)', async () => {
  const { fetchImpl, at } = openApp('/workspace', ['clinician']);
  await userEvent.click((await sidebarNav()).getByRole('link', { name: HELP_WORDS.button }));
  const box = await screen.findByRole('textbox', { name: HELP_WORDS.ask });
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
  const before = fetchImpl.mock.calls.length;
  const stored = { local: JSON.stringify({ ...window.localStorage }), session: JSON.stringify({ ...window.sessionStorage }) };
  const address = `${at().pathname}${at().search}${at().hash}`;
  await userEvent.type(box, 'held result{Enter}');
  // The articles are pharmacist-signed (single-pharmacist governance), so a product question goes to the help lane exactly once.
  await vi.waitFor(() => expect(fetchImpl.mock.calls.length).toBe(before + 1));
  const sent = fetchImpl.mock.calls.slice(before);
  expect(sent).toHaveLength(1);
  expect(new URL(String(sent[0][0]), 'http://synthetic').pathname).toBe('/api/v1/help/answer');
  await userEvent.type(box, 'can my patient take clopidogrel{Enter}');
  expect(screen.getAllByRole('listitem', { name: HELP_WORDS.helpSays })).toHaveLength(2);
  // The refused patient question is answered on the page: it sends nothing at all.
  expect(fetchImpl.mock.calls.length).toBe(before + 1);
  expect({ local: JSON.stringify({ ...window.localStorage }), session: JSON.stringify({ ...window.sessionStorage }) }).toEqual(stored);
  expect(`${at().pathname}${at().search}${at().hash}`).toBe(address);
});

it('opens at an article when one is asked for, from any page (requestOpenHelp, UI slice 3)', async () => {
  const { at } = openApp('/workspace', ['clinician']);
  await sidebarNav();
  requestOpenHelp('held-results');
  expect(await screen.findByRole('article', { name: `${HELP_WORDS.from}: ${titleOf('held-results')}` })).toBeVisible();
  expect(at().pathname).toBe('/assistant');
  expect(screen.getByRole('link', { name: HELP_WORDS.backToHome })).toHaveAttribute('href', '/workspace');
});

// Planned in plan-slice-c1b.md section 6 ("gone after sign-out"). The real sign-out and sign-in, in one tab that is never reloaded: a reload would
// empty the conversation by itself and prove nothing.
it('ends the conversation at sign-out: the next person to sign in finds nothing of it', async () => {
  const { router } = openApp('/workspace', ['clinician']);
  await userEvent.click((await sidebarNav()).getByRole('link', { name: HELP_WORDS.button }));
  await userEvent.type(await screen.findByRole('textbox', { name: HELP_WORDS.ask }), 'what is a held result{Enter}');
  expect(within(screen.getByRole('log', { name: HELP_WORDS.conversation })).getByRole('listitem', { name: HELP_WORDS.you })).toHaveTextContent('what is a held result');

  await userEvent.click(screen.getByRole('button', { name: 'Account, clinician' }));
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

  await act(async () => router.navigate('/auth/callback'));
  await userEvent.click((await sidebarNav()).getByRole('link', { name: HELP_WORDS.button }));
  expect(await screen.findByRole('textbox', { name: HELP_WORDS.ask })).toBeVisible();
  expect(screen.queryByRole('log', { name: HELP_WORDS.conversation })).not.toBeInTheDocument();
  expect(screen.queryByText('what is a held result')).not.toBeInTheDocument();
  // As before anything was asked: the page's own questions are offered again.
  expect(screen.getByRole('region', { name: HELP_WORDS.forThisPage })).toBeVisible();
});
