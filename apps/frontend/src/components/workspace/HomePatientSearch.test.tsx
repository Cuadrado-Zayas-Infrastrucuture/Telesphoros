import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PatientDto } from '@telesphoros/shared-types';
import { expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// Spec 066, step 1 of the redesign: Home's search always covers every patient. Hand-written expectations; `fetch` is replaced at the boundary,
// so the real client, hook and page run. Synthetic labels only.

const patient = (n: number): PatientDto => ({
  id: `0f8fad5b-d9cb-469f-a165-${String(n).padStart(12, '0')}`,
  label: `SYN-${n}`,
  createdAt: '2026-10-28T12:00:00.000Z',
  updatedAt: '2026-10-28T12:00:00.000Z',
  mergedInto: null,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pageOf = (data: PatientDto[], page = 1, total = data.length) => json({ data, meta: { page, pageSize: 20, total, totalPages: Math.ceil(total / 20) } });

async function openHome(search: (url: URL) => Response | Promise<Response>) {
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    if (url.pathname === '/api/v1/me') return json({ roles: ['reader'] });
    if (url.pathname === '/api/v1/patients') return url.searchParams.has('labelContains') ? search(url) : pageOf([patient(1)], 1, 45);
    if (url.pathname === '/api/v1/evaluations') return json({ data: [], meta: { page: 1, pageSize: 5, total: 0, totalPages: 0 } });
    return json({}, 404);
  });
  const view = renderApp('/workspace', { signedInAs: ['reader'], fetchImpl });
  const box = within(await screen.findByRole('search'));
  const searches = () => fetchImpl.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('labelContains'));
  return { ...view, box, field: box.getByRole('textbox', { name: 'Find a patient' }), searches };
}

it('typing finds a patient among all of them, with one request once the typing stops, and the match opens the patient', async () => {
  const { box, field, searches, container } = await openHome(() => pageOf([patient(204)]));
  expect(searches()).toEqual([]);
  await userEvent.type(field, ' SYN-204 ');
  expect(field).toHaveAccessibleDescription('Searching all patients…');
  const match = await box.findByRole('link', { name: 'SYN-204' });
  expect(match).toHaveAttribute('href', `/patients/${patient(204).id}`);
  expect(field).toHaveAccessibleDescription('Searched all patients: 1 match.');
  expect(searches()).toEqual(['http://api.test/api/v1/patients?page=1&pageSize=20&order=desc&labelContains=SYN-204']);
  expect(await axe(container)).toHaveNoViolations();
});

it('puts the code typed in full first, above longer codes that contain it, so the look-alike is not the first choice', async () => {
  const { box, field } = await openHome(() => pageOf([patient(2041), patient(2040), patient(204)]));
  await userEvent.type(field, 'syn-204');
  await box.findByRole('link', { name: 'SYN-204' });
  expect(box.getAllByRole('link').map((link) => link.textContent)).toEqual(['SYN-204', 'SYN-2041', 'SYN-2040']);
});

it('a whole code and Enter opens that patient, whether Enter comes before the answer or after it, and past longer codes that contain it', async () => {
  for (const wait of [false, true]) {
    const { box, field, router, unmount } = await openHome(() => pageOf([patient(2041), patient(204)]));
    await userEvent.type(field, 'syn-204');
    if (wait) await box.findByRole('link', { name: 'SYN-204' });
    await userEvent.type(field, '{Enter}');
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/patients/${patient(204).id}`));
    unmount();
  }
});

it('Enter on part of a code never opens a patient, even when only one matches', async () => {
  const { box, field, router } = await openHome(() => pageOf([patient(2041)]));
  await userEvent.type(field, 'SYN-20{Enter}{Enter}');
  expect(await box.findByRole('link', { name: 'SYN-2041' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/workspace');
});

it('Enter on an already-loaded partial search does not auto-open a patient later when More matches loads page 2', async () => {
  const exactPatient = { ...patient(7), label: 'SYN-7' };
  const { box, field, router } = await openHome((url) =>
    url.searchParams.get('page') === '2'
      ? pageOf([exactPatient], 2, 21)
      : pageOf(
          Array.from({ length: 20 }, (_, index) => ({ ...patient(700 + index), label: `SYN-7${String(index).padStart(2, '0')}` })),
          1,
          21,
        ),
  );
  await userEvent.type(field, 'SYN-7');
  expect(await box.findAllByRole('link')).toHaveLength(5);
  await userEvent.type(field, '{Enter}');
  expect(router.state.location.pathname).toBe('/workspace');
  await userEvent.click(box.getByRole('button', { name: 'More matches' }));
  expect(await box.findByRole('link', { name: 'SYN-7' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/workspace');
});

it('forgets an Enter once the text changes: a whole code typed afterwards waits for its own Enter', async () => {
  const { box, field, router, searches } = await openHome((url) =>
    url.searchParams.get('labelContains') === 'SYN-204' ? pageOf([patient(204)]) : new Promise<Response>(() => undefined),
  );
  await userEvent.type(field, 'SYN-20{Enter}');
  expect(searches()).toHaveLength(1);
  await userEvent.type(field, '4');
  expect(await box.findByRole('link', { name: 'SYN-204' })).toBeVisible();
  expect(router.state.location.pathname).toBe('/workspace');
});

it('shows five matches, counts them all, and More matches reaches every one, the next page included', async () => {
  const { box, field, searches } = await openHome((url) =>
    url.searchParams.get('page') === '2'
      ? pageOf([patient(7)], 2, 21)
      : pageOf(
          Array.from({ length: 20 }, (_, index) => patient(170 + index)),
          1,
          21,
        ),
  );
  await userEvent.type(field, '7{Enter}');
  expect(await box.findAllByRole('link')).toHaveLength(5);
  expect(field).toHaveAccessibleDescription('Searched all patients: 21 matches.');
  await userEvent.click(box.getByRole('button', { name: 'More matches' }));
  expect(await box.findByRole('link', { name: 'SYN-7' })).toBeVisible();
  expect(box.getAllByRole('link')).toHaveLength(21);
  expect(box.queryByRole('button', { name: 'More matches' })).not.toBeInTheDocument();
  expect(searches()).toHaveLength(2);
});

it('says no match only after every patient was searched, and clearing the field clears the answer', async () => {
  const { box, field } = await openHome(() => pageOf([]));
  await userEvent.type(field, 'SYN-99');
  expect(box.queryByText(/no match/)).not.toBeInTheDocument();
  await vi.waitFor(() => expect(field).toHaveAccessibleDescription('Searched all patients: no match.'));
  await userEvent.clear(field);
  expect(box.queryByText(/Searched all patients/)).not.toBeInTheDocument();
});

it('a failed search never looks like no match, and Retry searches again', async () => {
  let down = true;
  const { box, field } = await openHome(() => (down ? json({}, 500) : pageOf([patient(204)])));
  await userEvent.type(field, 'SYN-204{Enter}');
  expect(await box.findByRole('alert')).toHaveTextContent('Patients could not be searched.');
  expect(box.queryByText(/no match|Searched all patients/)).not.toBeInTheDocument();
  down = false;
  await userEvent.click(box.getByRole('button', { name: 'Retry searching all patients' }));
  expect(await box.findByRole('link', { name: 'SYN-204' })).toBeVisible();
});

it('never sends a text that no code can hold, and says which characters it takes', async () => {
  const { box, field, searches } = await openHome(() => pageOf([]));
  await userEvent.type(field, 'SYN 2{Enter}');
  expect(await box.findByText('Use letters, numbers and hyphens only.')).toBeVisible();
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(searches()).toEqual([]);
});
