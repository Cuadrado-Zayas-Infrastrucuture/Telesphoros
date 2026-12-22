import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type PatientMedicationDto, type Role } from '@telesphoros/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { RECOVERY_SCOPE, renderApp } from '@/test/authTestUtils';

// The drug list the server reports, apart from the real list's version: the fixture's list is 'b', so a record stamped 'a' is retired.
const LIST = {
  version: 'b'.repeat(64),
  rxnormRelease: '2026-01-05',
  cpicRelease: '2025-10',
  attribution:
    'This product uses publicly available data courtesy of the U.S. National Library of Medicine (NLM), National Institutes of Health, Department of Health and Human Services; NLM is not responsible for the product and does not endorse or recommend this or any other product.',
  currencyNotice: 'This bundled snapshot may not reflect the most current or accurate NLM data.',
  accessedAt: '2026-01-05T00:00:00.000Z',
};
const DRUGS: Record<string, { rxcui: string; name: string; displayName: string; tty: 'IN' }> = {
  '5470': { rxcui: '5470', name: 'hydralazine', displayName: 'hydrALAZINE', tty: 'IN' },
  '2670': { rxcui: '2670', name: 'codeine', displayName: 'codeine', tty: 'IN' },
};
const SEARCH: Record<string, (typeof DRUGS)[string][]> = {
  hydralaz: [DRUGS['5470']!],
  codeine: [DRUGS['2670']!],
};

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const ENTRY = '1f8fad5b-d9cb-469f-a165-70867728950e';
const row: PatientMedicationDto = {
  id: ENTRY,
  entryId: ENTRY,
  patientId: ID,
  version: 1,
  current: true,
  rxcui: '5470',
  name: 'hydralazine',
  listVersion: LIST.version,
  status: 'active',
  startMonth: '2026-01',
  stopMonth: null,
  source: 'clinician-entered',
  createdAt: '2026-11-01T12:00:00.000Z',
  createdBy: 'synthetic',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
async function open(roles: Role[] = ['clinician'], rows: PatientMedicationDto[] = [], mode: 'normal' | 'lost' | 'stale' | 'fenced' = 'normal') {
  const posts: Record<string, unknown>[] = [];
  let current = rows;
  const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), 'http://synthetic');
    if (path.pathname.endsWith('/medications')) {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        posts.push(body);
        if (mode === 'fenced') return json({ error: { message: 'DO-NOT-ECHO', details: [{ reason: 'medication-writes-fenced' }] } }, 503);
        if (mode === 'stale') return json({ error: { message: 'DO-NOT-ECHO', details: [{ reason: 'medication-changed' }] } }, 409);
        if (mode === 'lost' && posts.length === 1) throw new Error('DO-NOT-ECHO');
        const next = { ...row, ...body, version: body.expectedVersion ? body.expectedVersion + 1 : 1 };
        delete next.requestId;
        delete next.expectedVersion;
        current = [next];
        return json(next, 201);
      }
      return json({ items: path.searchParams.has('version') ? [{ ...row, current: false }] : current });
    }
    // The drug picker reads the list from the server now; these branches answer its search, resolve and metadata before the fallback.
    if (path.pathname.includes('/medications/drugs/search')) {
      const q = path.searchParams.get('q') ?? '';
      return json({ list: LIST, items: SEARCH[q] ?? [] });
    }
    if (path.pathname.endsWith('/medications/drugs')) return json({ list: LIST });
    const resolved = path.pathname.match(/\/medications\/drugs\/([0-9]+)$/);
    if (resolved) {
      const item = DRUGS[resolved[1]!];
      return item ? json({ list: LIST, item }) : json({ error: { message: 'Drug not found in the verified list.' } }, 404);
    }
    if (path.pathname.endsWith('/demographics')) return json({ error: { details: [{ reason: 'no-demographics' }] } }, 404);
    if (path.pathname === `/api/v1/patients/${ID}`) return json({ id: ID, label: 'SYN-MEDICATION', createdAt: row.createdAt, updatedAt: row.createdAt, mergedInto: null });
    if (path.pathname.endsWith('/me/recovery-scope')) return json({ recoveryScope: RECOVERY_SCOPE });
    // The timeline's reads, served empty: the stored results and the follow-up list it lists beside the sections.
    if (path.pathname === '/api/v1/evaluations') return json({ data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
    if (path.pathname.endsWith('/followups'))
      return json({ currentActor: 'person-1', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    if (path.pathname.includes('/patients') || path.pathname.includes('/reports')) return json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    return json({ roles });
  });
  const view = renderApp(`/patients/${ID}#medications-heading`, { signedInAs: roles, fetchImpl });
  const region = within(await screen.findByRole('region', { name: 'Medications' }));
  await region.findByText(rows.length ? 'Start: 2026-01 · Stop: Not recorded' : 'No medications recorded yet.');
  // Recording is gated on the list metadata, so wait for it before any test clicks Add, Correct or Stop.
  await region.findByText('Drug list information');
  return { region, posts, view, fetchImpl };
}

describe('patient medication capture', () => {
  it('makes NLM attribution and source currency available in a collapsed disclosure', async () => {
    const { region } = await open(['reader'], [row]);
    const attribution = region.getByText(/This product uses publicly available data courtesy of/);
    expect(attribution).not.toBeVisible();
    await userEvent.click(region.getByText('Drug list information'));
    expect(attribution).toBeVisible();
    expect(attribution).toHaveTextContent('U.S. National Library of Medicine');
    expect(attribution).toHaveTextContent('does not endorse or recommend');
    expect(region.getByText('This bundled snapshot may not reflect the most current or accurate NLM data.')).toBeVisible();
  });
  it('offers local suggestions and requires an explicit keyboard choice before saving', async () => {
    const { region, posts } = await open();
    await userEvent.click(region.getByRole('button', { name: 'Add medication' }));
    const input = region.getByRole('combobox', { name: 'Drug' });
    await userEvent.type(input, 'hydralaz');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    // The search is debounced, so wait for its answer before driving the keyboard flow.
    await region.findByRole('option', { name: 'hydralazine' });
    await userEvent.keyboard('{Enter}');
    expect(posts).toHaveLength(0);
    await userEvent.click(region.getByRole('button', { name: 'Save medication' }));
    expect(await region.findByRole('alert')).toHaveTextContent('Choose a drug');
    // The failed save moves focus off the field, so the list closes; choosing again starts from the field, where the answered search is still
    // the current one.
    await userEvent.click(input);
    await region.findByRole('option', { name: 'hydralazine' });
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(input).toHaveValue('hydrALAZINE');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(region.getByRole('button', { name: 'Save medication' }));
    await region.findByText('Medication saved.');
    expect(posts[0]).toMatchObject({ rxcui: '5470' });
  });

  it('clears a chosen code when its search text changes and does not choose on Escape', async () => {
    const { region, posts } = await open();
    await userEvent.click(region.getByRole('button', { name: 'Add medication' }));
    const input = region.getByRole('combobox', { name: 'Drug' });
    await userEvent.type(input, 'hydralaz');
    await userEvent.click(await region.findByRole('option', { name: 'hydralazine' }));
    await userEvent.clear(input);
    await userEvent.type(input, 'codeine');
    await userEvent.keyboard('{Escape}');
    expect(region.queryByRole('listbox')).toBeNull();
    await userEvent.click(region.getByRole('button', { name: 'Save medication' }));
    expect(await region.findByRole('alert')).toHaveTextContent('Choose a drug');
    expect(posts).toHaveLength(0);
  });
  it('shows active first, FDA Tall Man visually, plain accessible names and recorded source/months', async () => {
    const stopped = {
      ...row,
      entryId: '2f8fad5b-d9cb-469f-a165-70867728950e',
      name: 'codeine',
      rxcui: '2670',
      status: 'stopped' as const,
      source: 'patient-reported' as const,
      stopMonth: '2026-03',
    };
    const { region } = await open(['reader'], [stopped, row]);
    const entries = region.getAllByRole('listitem');
    expect(within(entries[0]).getByRole('heading', { name: 'hydralazine' })).toHaveTextContent('hydrALAZINE');
    expect(entries[0]).toHaveTextContent('Active');
    expect(entries[0]).toHaveTextContent('Clinician-entered');
    expect(entries[1]).toHaveTextContent('Stopped');
    expect(entries[1]).toHaveTextContent('Patient-reported');
    expect(entries[1]).toHaveTextContent('Stop: 2026-03');
  });

  it.each<Role>(['reader', 'reviewer'])('offers %s no medication writes', async (role) => {
    const { region } = await open([role], [row]);
    await userEvent.click(region.getByRole('button', { name: 'Details for hydralazine' }));
    expect(region.queryByRole('button', { name: 'Add medication' })).toBeNull();
    expect(region.queryByRole('button', { name: 'Correct hydralazine' })).toBeNull();
    expect(region.queryByRole('button', { name: 'Stop hydralazine' })).toBeNull();
  });

  it('filters in lower case, selects a coded Tall Man name and retries with the same request id after a lost response', async () => {
    const { region, posts } = await open(['clinician'], [], 'lost');
    await userEvent.click(region.getByRole('button', { name: 'Add medication' }));
    await userEvent.type(region.getByRole('combobox', { name: 'Drug' }), 'hydralaz');
    expect(await region.findByRole('option', { name: 'hydralazine' })).toHaveTextContent('hydrALAZINE');
    await userEvent.clear(region.getByRole('combobox', { name: 'Drug' }));
    await userEvent.type(region.getByRole('combobox', { name: 'Drug' }), 'hydralaz');
    await userEvent.click(await region.findByRole('option', { name: 'hydralazine' }));
    await userEvent.selectOptions(region.getByLabelText('Source'), 'patient-reported');
    await userEvent.click(region.getByRole('button', { name: 'Save medication' }));
    expect(await region.findByRole('alert')).not.toHaveTextContent('DO-NOT-ECHO');
    await userEvent.click(region.getByRole('button', { name: 'Save medication' }));
    await region.findByText('Medication saved.');
    expect(posts).toHaveLength(2);
    expect(posts[0]).toEqual(posts[1]);
    expect(posts[0]).toMatchObject({ rxcui: '5470', source: 'patient-reported', status: 'active', startMonth: null, stopMonth: null });
    expect(posts[0]).not.toHaveProperty('name');
    expect(posts[0]).not.toHaveProperty('displayName');
  });

  it('stops by adding the next version with the version the clinician saw', async () => {
    const { region, posts } = await open(['clinician'], [row]);
    await userEvent.click(region.getByRole('button', { name: 'Details for hydralazine' }));
    await userEvent.click(region.getByRole('button', { name: 'Stop hydralazine' }));
    fireEvent.change(region.getByLabelText('Stop month (optional)'), { target: { value: '2026-03' } });
    await userEvent.click(region.getByRole('button', { name: 'Save stopped medication' }));
    await region.findByText('Medication saved.');
    expect(posts[0]).toMatchObject({ entryId: ENTRY, expectedVersion: 1, rxcui: '5470', status: 'stopped', startMonth: '2026-01', stopMonth: '2026-03' });
    expect(region.queryByRole('button', { name: 'Stop hydralazine' })).toBeNull();
    await userEvent.click(region.getByRole('button', { name: 'Details for hydralazine' }));
    await userEvent.click(region.getByRole('button', { name: 'Earlier versions of hydralazine' }));
    await region.findByText('Version 1 (earlier)');
  });

  it.each(['Stop', 'Correct'] as const)('keeps a retired recorded ingredient visible when opening %s', async (action) => {
    const retired = { ...row, rxcui: '991001', name: 'SYN-retired-ingredient', listVersion: 'a'.repeat(64) };
    const { region, posts, view } = await open(['clinician'], [retired]);
    await userEvent.click(region.getByRole('button', { name: `Details for ${retired.name}` }));
    await userEvent.click(region.getByRole('button', { name: `${action} ${retired.name}` }));
    // The form resolves the recorded code against the current list before it says the ingredient is retired.
    expect(await region.findByLabelText('Recorded drug')).toHaveValue(retired.name);
    expect(region.getByLabelText('Recorded drug')).toHaveAttribute('readonly');
    expect(region.getByText('This ingredient is no longer in the current list. Its recorded identity is retained.')).toBeVisible();
    expect(await axe(view.container)).toHaveNoViolations();
    if (action === 'Correct') await userEvent.selectOptions(region.getByLabelText('Source'), 'patient-reported');
    await userEvent.click(region.getByRole('button', { name: action === 'Stop' ? 'Save stopped medication' : 'Save correction' }));
    await region.findByText('Medication saved.');
    expect(posts[0]).toMatchObject({
      entryId: ENTRY,
      expectedVersion: 1,
      rxcui: retired.rxcui,
      listVersion: LIST.version,
      ...(action === 'Stop' ? { status: 'stopped' } : { source: 'patient-reported' }),
    });
  });

  it('keeps the form and retry id when medication recording is paused', async () => {
    const { region, posts } = await open(['clinician'], [row], 'fenced');
    await userEvent.click(region.getByRole('button', { name: 'Details for hydralazine' }));
    await userEvent.click(region.getByRole('button', { name: 'Correct hydralazine' }));
    await userEvent.selectOptions(region.getByLabelText('Source'), 'patient-reported');
    await userEvent.click(region.getByRole('button', { name: 'Save correction' }));
    expect(await region.findByRole('alert')).toHaveTextContent('Medication recording is temporarily paused. Your entries are kept; retry later.');
    expect(region.getByLabelText('Source')).toHaveValue('patient-reported');
    expect(region.queryByText('Medication saved.')).toBeNull();
    expect(region.queryByText('DO-NOT-ECHO')).toBeNull();
    await userEvent.click(region.getByRole('button', { name: 'Save correction' }));
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
  });

  it('retains a rejected stale correction without presenting it as saved', async () => {
    const { region, posts } = await open(['clinician'], [row], 'stale');
    await userEvent.click(region.getByRole('button', { name: 'Details for hydralazine' }));
    await userEvent.click(region.getByRole('button', { name: 'Correct hydralazine' }));
    await userEvent.selectOptions(region.getByLabelText('Source'), 'patient-reported');
    await userEvent.click(region.getByRole('button', { name: 'Save correction' }));
    expect(await region.findByRole('alert')).toHaveTextContent('Cancel and reload');
    expect(region.getByLabelText('Source')).toHaveValue('patient-reported');
    expect(region.queryByText('Medication saved.')).toBeNull();
    expect(posts).toHaveLength(1);
  });

  it('has no accessibility violations with the medication form expanded', async () => {
    const { region, view } = await open();
    await userEvent.click(region.getByRole('button', { name: 'Add medication' }));
    expect(await axe(view.container)).toHaveNoViolations();
  });

  it('refuses free text and reversed months before making a write request', async () => {
    const { region, posts } = await open();
    await userEvent.click(region.getByRole('button', { name: 'Add medication' }));
    await userEvent.type(region.getByRole('combobox', { name: 'Drug' }), 'not-a-listed-ingredient');
    expect(await region.findByText('No matching drugs in the checked list — this check covers the bundled drug list.')).toBeVisible();
    fireEvent.submit(region.getByRole('form', { name: 'Add medication' }));
    expect(await region.findByRole('alert')).toHaveTextContent('Choose a drug');
    expect(posts).toHaveLength(0);
    await userEvent.clear(region.getByRole('combobox', { name: 'Drug' }));
    await userEvent.clear(region.getByRole('combobox', { name: 'Drug' }));
    await userEvent.type(region.getByRole('combobox', { name: 'Drug' }), 'hydralaz');
    await userEvent.click(await region.findByRole('option', { name: 'hydralazine' }));
    await userEvent.selectOptions(region.getByLabelText('Status'), 'stopped');
    fireEvent.change(region.getByLabelText('Start month (optional)'), { target: { value: '2026-03' } });
    fireEvent.change(region.getByLabelText('Stop month (optional)'), { target: { value: '2026-02' } });
    fireEvent.submit(region.getByRole('form', { name: 'Add medication' }));
    expect(await region.findByRole('alert')).toHaveTextContent('Stop must not precede start');
    expect(posts).toHaveLength(0);
  });

  it('hides the previous patient while the next patient is loading', async () => {
    const { view, fetchImpl } = await open(['clinician'], [row]);
    const next = '3f8fad5b-d9cb-469f-a165-70867728950e';
    const original = fetchImpl.getMockImplementation()!;
    fetchImpl.mockImplementation((url, init) => (String(url).includes(next) ? new Promise<Response>(() => undefined) : original(url, init)));
    await act(async () => {
      await view.router.navigate(`/patients/${next}`);
    });
    expect(screen.queryByRole('heading', { name: 'SYN-MEDICATION' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Medications' })).toBeNull();
  });
});
