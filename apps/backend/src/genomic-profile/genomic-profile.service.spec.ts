import type { Principal } from '../auth/principal';
import type { EvaluationsService } from '../lab-reports/evaluations.service';
import type { GeneModifierSet } from '../gene-modifiers/gene-modifier-set';
import type { PatientMedicationsService } from '../patient-medications/patient-medications.service';
import { GENOMIC_PROFILE_MAX_PAGES, GenomicProfileService } from './genomic-profile.service';

// Spec 044 slice A (GP-7): the service reads the medications, then the current evaluations, and nothing else. Each stub holds only the one method
// the service may call, so any other call (a write, a second read) is a TypeError and fails the test.

const principal: Principal = { sub: 'syn-reader', tenantId: 'syn-tenant', roles: ['reader'] };
const PATIENT = '00000000-0000-4000-8000-0000000000b1';

function stubs(order: string[], capped = false, modifiers?: GeneModifierSet, items: unknown[] = []) {
  const medications = {
    read: jest.fn(async () => {
      order.push('medications');
      return { items };
    }),
  };
  const evaluations = {
    currentForPatient: jest.fn(async () => {
      order.push('evaluations');
      return { items: [], capped };
    }),
  };
  const service = new GenomicProfileService(evaluations as unknown as EvaluationsService, medications as unknown as PatientMedicationsService, modifiers);
  return { service, medications, evaluations };
}

describe('GenomicProfileService', () => {
  it('reads the medications first (their read answers 404 for an unknown patient), then the current evaluations, with the page cap', async () => {
    const order: string[] = [];
    const { service, medications, evaluations } = stubs(order);
    await service.read(principal, PATIENT, {});
    expect(order).toEqual(['medications', 'evaluations']);
    expect(medications.read).toHaveBeenCalledWith(principal, PATIENT, {});
    expect(evaluations.currentForPatient).toHaveBeenCalledWith(principal, PATIENT, GENOMIC_PROFILE_MAX_PAGES);
  });

  it('stops at the medications read when it refuses, and reads no evaluation', async () => {
    const order: string[] = [];
    const { service, medications, evaluations } = stubs(order);
    medications.read.mockRejectedValueOnce(new Error('not found'));
    await expect(service.read(principal, PATIENT, {})).rejects.toThrow('not found');
    expect(evaluations.currentForPatient).not.toHaveBeenCalled();
  });

  it('passes the cap and the checked drug through to the profile', async () => {
    const { service } = stubs([], true);
    const profile = await service.read(principal, PATIENT, { rxcui: '111' });
    expect(profile).toMatchObject({ patientId: PATIENT, capped: true, check: { rxcui: '111', word: 'no-guideline-loaded' } });
  });

  // Spec 039 D2: the service resolves combination-ness from the verified list, so the profile's checks carry it.
  it('marks a combination medication and a single ingredient from the verified list', async () => {
    const items = [
      { rxcui: '1945211', name: '5-hydroxytryptophan / melatonin', status: 'active', current: true, startMonth: null },
      { rxcui: '42355', name: 'fluvoxamine', status: 'active', current: true, startMonth: null },
    ];
    const { service } = stubs([], false, undefined, items);
    const profile = await service.read(principal, PATIENT, { rxcui: '1945211' });
    expect(profile.medications.map((m) => [m.rxcui, m.combination])).toEqual([
      ['1945211', true],
      ['42355', false],
    ]);
    expect(profile.check).toMatchObject({ rxcui: '1945211', combination: true });
  });

  // Spec 045 N2: the service hands the builder the loaded lists, or says none is loaded. The rules themselves are the builder's tests.
  it('passes the loaded gene modifier lists to the profile, and says when none is loaded', async () => {
    const modifiersOf = jest.fn(() => []);
    const items = [{ rxcui: '900', name: 'drugm', status: 'active', current: true, startMonth: null }];
    const { service } = stubs([], false, { modifiersOf } as unknown as GeneModifierSet, items);
    expect(await service.read(principal, PATIENT, {})).toMatchObject({ modifierLists: { loaded: true }, medications: [{ rxcui: '900', contextNotices: [] }] });
    // no stored result and no gene: nothing to look up
    expect(modifiersOf).not.toHaveBeenCalled();
    const without = stubs([], false, undefined, items).service;
    expect(await without.read(principal, PATIENT, {})).toMatchObject({ modifierLists: { loaded: false } });
  });

  it('forwards addRxcui and stopRxcui to buildGenomicProfile with no extra store reads or writes (spec 064)', async () => {
    const items = [{ rxcui: '32937', name: 'paroxetine', status: 'active', current: true, startMonth: '2026-01' }];
    const { service, medications, evaluations } = stubs([], false, undefined, items);
    const result = await service.read(principal, PATIENT, { addRxcui: ['42355'], stopRxcui: ['32937'] });
    expect(medications.read).toHaveBeenCalledTimes(1);
    expect(evaluations.currentForPatient).toHaveBeenCalledTimes(1);
    expect(result.simulation).toMatchObject({
      addedRxcuis: ['42355'],
      stoppedRxcuis: ['32937'],
    });
    expect(result.simulation!.medicationDiffs.find((m) => m.rxcui === '42355')).toMatchObject({
      name: 'fluvoxamine',
      scenarioState: 'simulated-add',
      word: 'no-guideline-loaded',
    });
  });
});
