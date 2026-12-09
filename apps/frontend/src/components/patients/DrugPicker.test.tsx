import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DrugPicker } from '@/components/patients/DrugPicker';
import { SubmitError } from '@/lib/api';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', async (original) => ({ ...(await original<typeof import('@/auth/AuthProvider')>()), useAuth: () => auth }));

// Invented codes and names, apart from hydroxyzine for the FDA Tall Man form: a fixture, never product drug data.
const PATIENT = '22222222-2222-4222-8222-222222222222';
const LIST = {
  version: 'a'.repeat(64),
  rxnormRelease: 'fixture',
  cpicRelease: 'fixture',
  attribution: 'fixture',
  currencyNotice: 'fixture',
  accessedAt: '2026-01-05T00:00:00.000Z',
};
const suggestion = (rxcui: string, name: string, displayName = name, tty: 'IN' | 'MIN' = 'IN', brand?: string) => ({ rxcui, name, displayName, tty, ...(brand ? { brand } : {}) });
const SEARCH: Record<string, ReturnType<typeof suggestion>[]> = {
  combo: [suggestion('991010', 'synthetic alpha / synthetic beta', 'synthetic alpha / synthetic beta', 'MIN', 'Combobrand')],
  calma: [suggestion('991001', 'hydroxyzine', 'hydrOXYzine', 'IN', 'Calmabrand')],
  synth: [suggestion('991002', 'synthetic alpha', 'synthetic alpha', 'IN', 'Synthabrand'), ...Array.from({ length: 6 }, (_, i) => suggestion(`99110${i}`, `synthetic gamma ${i}`))],
  'not-a-listed-ingredient': [],
};
const RESOLVE: Record<string, ReturnType<typeof suggestion>> = {
  '991001': suggestion('991001', 'hydroxyzine', 'hydrOXYzine'),
  '991010': suggestion('991010', 'synthetic alpha / synthetic beta', 'synthetic alpha / synthetic beta', 'MIN'),
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const serve = async (path: string) => {
  const search = path.match(/drugs\/search\?q=([^&]*)/);
  if (search) return json({ list: LIST, items: SEARCH[decodeURIComponent(search[1]!)] ?? [] });
  const resolve = path.match(/drugs\/([0-9]+)$/);
  if (resolve) {
    const item = RESOLVE[resolve[1]!];
    if (!item) throw new SubmitError('Drug not found in the verified list.', 404);
    return json({ list: LIST, item });
  }
  throw new Error(`unexpected drug request: ${path}`);
};

describe('drug picker', () => {
  it('finds an ingredient by brand, shows both names, and records the ingredient code', async () => {
    const onChange = vi.fn();
    auth.apiFetch.mockImplementation(serve);
    render(<DrugPicker patientId={PATIENT} value="" disabled={false} onChange={onChange} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'Drug' }), 'combo');
    const option = await screen.findByRole('option', { name: 'Combobrand (synthetic alpha / synthetic beta)' });
    expect(option).toHaveTextContent('Combobrand (synthetic alpha / synthetic beta)');
    await userEvent.click(option);
    expect(onChange).toHaveBeenLastCalledWith('991010', expect.objectContaining({ rxcui: '991010', brand: 'Combobrand' }));
    // The field then shows the ingredient, which is what the record keeps.
    expect(screen.getByRole('combobox', { name: 'Drug' })).toHaveValue('synthetic alpha / synthetic beta');
  });
  it('keeps Tall Man lettering visual only when a brand finds a listed look-alike name', async () => {
    auth.apiFetch.mockImplementation(serve);
    render(<DrugPicker patientId={PATIENT} value="" disabled={false} onChange={vi.fn()} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'Drug' }), 'calma');
    expect(await screen.findByRole('option', { name: 'Calmabrand (hydroxyzine)' })).toHaveTextContent('Calmabrand (hydrOXYzine)');
  });
  it('shows six suggestions and asks for more letters when the server returns a seventh', async () => {
    auth.apiFetch.mockImplementation(serve);
    render(<DrugPicker patientId={PATIENT} value="" disabled={false} onChange={vi.fn()} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'Drug' }), 'synth');
    const names = (await screen.findAllByRole('option')).map((option) => option.getAttribute('aria-label'));
    expect(names).toHaveLength(6);
    expect(names[0]).toBe('Synthabrand (synthetic alpha)');
    expect(screen.getByText('6 suggestions. Type more letters to narrow the list.')).toBeInTheDocument();
  });
  it('says a no-match is outside the checked list, not a misspelling', async () => {
    auth.apiFetch.mockImplementation(serve);
    render(<DrugPicker patientId={PATIENT} value="" disabled={false} onChange={vi.fn()} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'Drug' }), 'not-a-listed-ingredient');
    expect(await screen.findByText('No matching drugs in the checked list — this check covers the bundled drug list.')).toBeVisible();
    expect(screen.getByText('At least two letters. This check covers the bundled drug list only.')).toBeVisible();
  });
  it('resolves its initial code to the recorded name, and says when the code is unlisted', async () => {
    auth.apiFetch.mockImplementation(serve);
    const { rerender } = render(<DrugPicker patientId={PATIENT} value="991001" disabled={false} onChange={vi.fn()} />);
    expect(await screen.findByDisplayValue('hydrOXYzine')).toBeInTheDocument();
    rerender(<DrugPicker patientId={PATIENT} value="991003" disabled={false} onChange={vi.fn()} />);
    expect(await screen.findByText('Selected an unlisted drug.')).toBeInTheDocument();
  });
  it('says the list is not installed instead of failing when search answers 503', async () => {
    auth.apiFetch.mockImplementation(async (path: string) => {
      if (path.includes('drugs/search')) throw new SubmitError('The verified drug list is not installed.', 503);
      return serve(path);
    });
    render(<DrugPicker patientId={PATIENT} value="" disabled={false} onChange={vi.fn()} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'Drug' }), 'synth');
    expect(await screen.findByText('The drug list is not installed, so no suggestions are available.')).toBeVisible();
  });
});
