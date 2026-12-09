import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { genomicProfileDtoSchema, type GenomicProfileDto } from '@telesphoros/shared-types';
import { GenomicWhatIfSandbox } from './GenomicWhatIfSandbox';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => auth, SessionEndedError: class SessionEndedError extends Error {} }));

const profile: GenomicProfileDto = {
  patientId: '0f8fad5b-d9cb-469f-a165-70867728950e',
  clinicalUse: 'not-approved',
  capped: false,
  genes: [],
  awaitingLinkReview: [],
  medications: [{ rxcui: '123', name: 'drugz', word: 'review', knowledgeChanged: false, conflict: false, results: [] }],
  check: null,
};

beforeEach(() => {
  auth.apiFetch.mockReset();
  // The simulation read is not what this tests: the scenario is unavailable here, so the sandbox shows that instead of a diff.
  auth.apiFetch.mockResolvedValue(new Response(null, { status: 503 }));
});

it('the fixture is a valid genomic profile', () => {
  expect(() => genomicProfileDtoSchema.parse(profile)).not.toThrow();
});

it('opens with a stop already in the scenario when a medication row asked for it', () => {
  render(<GenomicWhatIfSandbox profile={profile} patientId={profile.patientId} initialStop={['123']} />);
  expect(screen.getByRole('button', { name: 'Keep drugz active' })).toBeVisible();
  expect(screen.getByText('Stopped in sandbox: drugz')).toBeVisible();
  // The banner and the read-only character are unchanged: nothing here saves.
  expect(screen.getByRole('heading', { name: 'Phenoconversion what-if sandbox' })).toBeVisible();
  expect(screen.getByText('Hypothetical scenario only — nothing is saved. Genotypes, phenotypes, and stored CPIC guidance remain unchanged.')).toBeVisible();
});

it('opens with an add already in the scenario when a drug check asked for it', () => {
  render(<GenomicWhatIfSandbox profile={profile} patientId={profile.patientId} initialAdd={['456']} />);
  expect(screen.getByRole('button', { name: 'Remove 456 from scenario' })).toBeVisible();
});

it('starts empty without a seed', () => {
  render(<GenomicWhatIfSandbox profile={profile} patientId={profile.patientId} />);
  expect(screen.getByRole('button', { name: 'Simulate stopping drugz' })).toBeVisible();
  expect(screen.queryByText(/Stopped in sandbox/)).not.toBeInTheDocument();
});
