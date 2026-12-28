import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { renderApp } from '@/test/authTestUtils';

it('offers one sign-in action and no overview detour when entering the protected workspace', async () => {
  const { client, router } = renderApp('/workspace');
  await screen.findByRole('heading', { name: 'Sign in' });
  const header = screen.getByRole('banner');
  expect(within(header).queryByRole('link', { name: 'Overview' })).not.toBeInTheDocument();
  expect(within(header).queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  expect(within(header).queryByRole('navigation')).not.toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'Sign in' });
  await userEvent.click(button);
  expect(client.signIn).toHaveBeenCalledWith('/workspace');
  expect(router.state.location.pathname).toBe('/signin');
});

it('comes back to the section a link named, not only to its page (specs/066 A4)', async () => {
  const { client } = renderApp('/patients/0f8fad5b-d9cb-469f-a165-70867728950e?keep=demo#followups');
  await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
  expect(client.signIn).toHaveBeenCalledWith('/patients/0f8fad5b-d9cb-469f-a165-70867728950e?keep=demo#followups');
});

it('puts the heading, and not the button, in the signal colour (specs/043 D6)', async () => {
  renderApp('/workspace');
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toHaveClass('text-signal');
  expect(screen.getByRole('button', { name: 'Sign in' }).className).not.toMatch(/signal/);
});
