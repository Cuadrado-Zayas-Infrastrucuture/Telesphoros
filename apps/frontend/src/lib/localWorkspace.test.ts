import type { Role } from '@telesphoros/shared-types';
import { describe, expect, it } from 'vitest';
import { landingAfterSignIn, signedInHome } from './localWorkspace';

describe('signedInHome and landingAfterSignIn (spec 049)', () => {
  it('routes writer and clinical read roles to /workspace, administrators to /usage, and others to /settings', () => {
    for (const role of ['clinician', 'reader', 'reviewer'] as Role[]) expect(signedInHome([role])).toBe('/workspace');
    expect(signedInHome(['admin', 'reader'] as Role[])).toBe('/workspace');
    expect(signedInHome(['admin'] as Role[])).toBe('/usage');
    expect(signedInHome([])).toBe('/settings');
  });

  it('lands on /workspace from the bare home page for clinical roles and preserves deeper paths', () => {
    for (const role of ['clinician', 'reader', 'reviewer'] as Role[]) expect(landingAfterSignIn('/', [role])).toBe('/workspace');
    expect(landingAfterSignIn('/', ['admin'] as Role[])).toBe('/');
    expect(landingAfterSignIn('/', [])).toBe('/');
    expect(landingAfterSignIn('/reports', ['clinician'])).toBe('/reports');
    expect(landingAfterSignIn('/reports/upload', ['clinician'])).toBe('/reports/upload');
    expect(landingAfterSignIn('/settings?tab=appearance', ['clinician'])).toBe('/settings?tab=appearance');
  });
});
