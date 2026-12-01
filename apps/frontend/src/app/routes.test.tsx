import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/routes';
import { AuthProvider } from '@/auth/AuthProvider';
import { API, fakeClient, fakeFetch, renderApp, renderSignedInAt } from '@/test/authTestUtils';

const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

describe('public pages', () => {
  it.each([
    ['/', 'PGx reports, interpreted with care.'],
    ['/signin', 'Sign in'],
    ['/signin/', 'Sign in'],
    ['/signin?source=header', 'Sign in'],
    ['/signed-out', 'You have been signed out'],
    ['/nope', 'Page not found'],
  ])('lazy-loads %s with exactly one h1, no accessibility violations, and no sign-in needed', async (path, title) => {
    const { container } = renderApp(path);
    expect(await heading(title)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const header = within(screen.getByRole('banner'));
    if (title === 'Sign in') {
      expect(header.queryByRole('link', { name: 'Sign in', exact: true })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
    } else if (title === 'You have been signed out') {
      expect(header.queryByRole('link', { name: 'Sign in', exact: true })).not.toBeInTheDocument();
      expect(header.queryByRole('navigation')).not.toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: 'Sign in', exact: true })).toHaveLength(1);
      expect(screen.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/signin');
    } else {
      expect(header.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/signin');
    }
    expect(await axe(container)).toHaveNoViolations();
  });

  it('gives every informative image a non-empty alt text', async () => {
    renderApp('/');
    await heading(/PGx reports, interpreted/);
    for (const img of screen.getAllByRole('img')) expect(img.getAttribute('alt')?.trim()).toBeTruthy();
  });

  it("shows a loading status, not a blank page, while the first page's code downloads", async () => {
    const { container } = renderApp('/signin');
    expect(within(container).getByRole('status')).toHaveTextContent('Loading…');
    expect(await heading('Sign in')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  });

  it('makes the skip link the first tab stop', async () => {
    const user = userEvent.setup();
    renderApp('/');
    await heading(/PGx reports, interpreted/);
    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
  });
});

describe('protected pages', () => {
  it('send an anonymous visitor to sign in, and remember where they were going', async () => {
    const { client } = renderApp('/reports/upload');
    expect(await heading('Sign in')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign in' }));
    expect(client.signIn).toHaveBeenCalledWith('/reports/upload');
  });

  it('let a clinician in, and show them the upload form', async () => {
    renderApp('/reports/upload', { signedInAs: ['clinician'] });
    expect(await heading('Attach a report')).toBeInTheDocument();
    expect(screen.getByLabelText(/report file/i)).toBeInTheDocument();
  });

  it('let an administrator in only if they also hold a clinical role', async () => {
    renderApp('/reports/upload', { signedInAs: ['admin', 'clinician'] });
    expect(await heading('Attach a report')).toBeInTheDocument();
  });

  it('tell an administrator alone that administration is not clinical access', async () => {
    renderApp('/reports/upload', { signedInAs: ['admin'] });
    expect(await heading('You do not have access to this page')).toBeInTheDocument();
    expect(screen.queryByLabelText(/report file/i)).not.toBeInTheDocument();
  });

  it.each([
    ['a reader', ['reader'] as const],
    ['a user with no role', [] as const],
  ])('tell %s politely that they lack access, instead of the form', async (_who, roles) => {
    const { container } = renderApp('/reports/upload', { signedInAs: [...roles] });
    expect(await heading('You do not have access to this page')).toBeInTheDocument();
    expect(screen.queryByLabelText(/report file/i)).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('hide the upload link from people who cannot use it', async () => {
    renderApp('/settings', { signedInAs: ['reader'] });
    await screen.findByRole('button', { name: 'Collapse sidebar' });
    expect(screen.queryByRole('link', { name: 'Upload report' })).not.toBeInTheDocument();
  });

  it('show Home, AI assistance, the role and a sign-out control in the sidebar to a clinician, and no chat (spec 052 RC-6, spec 053 C1b)', async () => {
    renderApp('/settings', { signedInAs: ['clinician'] });
    await screen.findByRole('button', { name: 'Collapse sidebar' });
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/workspace');
    expect(screen.getByRole('link', { name: 'AI assistance' })).toHaveAttribute('href', '/assistant');
    expect(screen.queryByRole('link', { name: 'Chat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upload report' })).not.toBeInTheDocument();
    const sidebar = document.querySelector('header.workspace-navigation') as HTMLElement;
    // Specs/034 D4: the role names the account row at the bottom, whose menu holds Sign out.
    await userEvent.setup().click(within(sidebar).getByRole('button', { name: 'Account, clinician' }));
    expect(within(sidebar).getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });

  it('offer the way back into the workspace on the landing header, with no sign-out there', async () => {
    await renderSignedInAt('/', { signedInAs: ['clinician'] });
    expect(await screen.findByRole('link', { name: 'Open workspace' })).toHaveAttribute('href', '/workspace');
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('sign out calls the identity client and forgets the user', async () => {
    const { client } = renderApp('/settings', { signedInAs: ['clinician'] });
    await screen.findByRole('button', { name: 'Collapse sidebar' });
    const sidebar = document.querySelector('header.workspace-navigation') as HTMLElement;
    const user = userEvent.setup();
    await user.click(within(sidebar).getByRole('button', { name: 'Account, clinician' }));
    await user.click(within(sidebar).getByRole('button', { name: 'Sign out' }));
    expect(client.signOut).toHaveBeenCalledTimes(1);
    expect(await heading('Sign in')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upload report' })).not.toBeInTheDocument();
  });
});

describe('the sign-in callback', () => {
  it('sends the user on to where they were going, replacing the callback URL in the history', async () => {
    const { router } = renderApp('/reports/upload', { signedInAs: ['clinician'] });
    await heading('Attach a report');
    expect(router.state.location.pathname).toBe('/reports/upload');
    // `replace`: going back must not return to the one-time-code URL.
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('shows a clear failure, with a way to try again, when the code cannot be redeemed', async () => {
    const client = fakeClient();
    client.completeSignIn.mockRejectedValue(new Error('invalid_grant'));
    const router = createMemoryRouter(routes, { initialEntries: ['/auth/callback'] });
    const { container } = render(
      <AuthProvider client={client} apiBaseUrl={API} fetchImpl={fakeFetch() as unknown as typeof fetch}>
        <RouterProvider router={router} />
      </AuthProvider>,
    );
    expect(await heading('Sign-in did not complete')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/signin');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('does not loop when the API rejects a fresh token: it stops with a message and never starts another sign-in', async () => {
    const { client } = renderApp('/reports/upload', {
      signedInAs: ['clinician'],
      fetchImpl: fakeFetch({ status: 401 }) as unknown as typeof fetch,
    });
    expect(await heading('Sign-in did not complete')).toBeInTheDocument();
    await waitFor(() => expect(client.signIn).not.toHaveBeenCalled());
  });
});
