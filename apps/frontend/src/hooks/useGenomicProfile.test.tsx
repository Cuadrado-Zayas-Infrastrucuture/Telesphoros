import { act, renderHook, waitFor } from '@testing-library/react';
import type { GenomicProfileDto } from '@telesphoros/shared-types';
import { expect, it, vi } from 'vitest';
import { useGenomicProfile } from './useGenomicProfile';

const apiFetch = vi.fn();
vi.mock('@/auth/AuthProvider', () => ({
  SessionEndedError: class SessionEndedError extends Error {},
  useAuth: () => ({ apiFetch }),
}));

const PATIENT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const profile: GenomicProfileDto = {
  patientId: PATIENT_ID,
  clinicalUse: 'not-approved',
  capped: false,
  genes: [],
  awaitingLinkReview: [],
  medications: [],
  check: null,
};

it('clears a previous failure when a subsequent refresh succeeds', async () => {
  apiFetch
    .mockResolvedValueOnce(new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } }))
    .mockResolvedValueOnce(new Response(JSON.stringify(profile), { status: 200, headers: { 'Content-Type': 'application/json' } }));

  const { result } = renderHook(() => useGenomicProfile(PATIENT_ID, true));
  await waitFor(() => expect(result.current.failed).toBe(true));

  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.read).toEqual({ kind: 'loaded', profile }));
  expect(result.current.failed).toBe(false);
});
