import { drugListSchema } from '@telesphoros/shared-types';
import type { Principal } from '../auth/principal';
import { AppException } from '../common/app-exception';
import type { Env } from '../config/env';
import type { PatientsRepository } from '../storage/patients.repository';
import type { PatientMedicationsRepository } from '../storage/patient-medications.repository';
import { PatientMedicationsService } from './patient-medications.service';

const principal: Principal = { sub: 'syn-clinician', tenantId: 'syn-tenant', roles: ['clinician'] };
const ID = '00000000-0000-4000-8000-000000000000';
// The same synthetic two-entry list the e2e fixture uses, plus one brand alias: one invented code, one real one.
const list = drugListSchema.parse({
  status: 'verified',
  version: 'b'.repeat(64),
  cpicRelease: 'synthetic-fixture',
  cpicSource: 'https://example.invalid',
  accessedAt: '2026-01-05T00:00:00.000Z',
  rxnormRelease: 'synthetic-fixture',
  attribution:
    'This product uses publicly available data courtesy of the U.S. National Library of Medicine (NLM), National Institutes of Health, Department of Health and Human Services; NLM is not responsible for the product and does not endorse or recommend this or any other product.',
  currencyNotice: 'This bundled snapshot may not reflect the most current or accurate NLM data.',
  citations: ['synthetic1', 'synthetic2', 'synthetic3'],
  sourceProperties: [
    { rxcui: '991001', name: 'syn-medication-zzyzx', tty: 'IN' },
    { rxcui: '991002', name: 'hydroxyzine', tty: 'IN' },
  ],
  brandProperties: [{ rxcui: '992003', name: 'Zzzyzx brand', tty: 'BN', ingredients: ['991001'] }],
  entries: [
    {
      rxcui: '991001',
      name: 'syn-medication-zzyzx',
      displayName: 'syn-medication-zzyzx',
      tty: 'IN',
      rxnormRelease: 'synthetic-fixture',
      brands: [{ rxcui: '992003', name: 'Zzzyzx brand' }],
    },
    { rxcui: '991002', name: 'hydroxyzine', displayName: 'hydrOXYzine', tty: 'IN', rxnormRelease: 'synthetic-fixture' },
  ],
});

const service = (withList: typeof list | null, patient: unknown = {}) =>
  new PatientMedicationsService({ findById: async () => patient } as unknown as PatientsRepository, {} as unknown as PatientMedicationsRepository, withList, {} as unknown as Env);

describe('PatientMedicationsService drug search', () => {
  it('returns the list facts without its entries', async () => {
    const out = await service(list).drugList(principal, ID);
    expect(out.list.version).toBe('b'.repeat(64));
    expect(out.list.attribution).toContain('National Library of Medicine');
    expect(out).not.toHaveProperty('entries');
  });
  it('ranks a prefix brand match first and honours the limit', async () => {
    const out = await service(list).searchDrugs(principal, ID, { q: 'zz', limit: 7 });
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toEqual({ rxcui: '991001', name: 'syn-medication-zzyzx', displayName: 'syn-medication-zzyzx', tty: 'IN', brand: 'Zzzyzx brand' });
    expect((await service(list).searchDrugs(principal, ID, { q: 'hydr', limit: 1 })).items).toHaveLength(1);
    expect((await service(list).searchDrugs(principal, ID, { q: 'qq', limit: 7 })).items).toEqual([]);
  });
  it('resolves a listed code and refuses an unknown one', async () => {
    expect((await service(list).resolveDrug(principal, ID, '991002')).item).toEqual({ rxcui: '991002', name: 'hydroxyzine', displayName: 'hydrOXYzine', tty: 'IN' });
    await expect(service(list).resolveDrug(principal, ID, '991003')).rejects.toThrow('Drug not found in the verified list.');
  });
  it('checks the patient before the list, and reports a missing list as unavailable', async () => {
    await expect(service(list, null).drugList(principal, ID)).rejects.toThrow('Patient not found.');
    for (const call of [
      (s: PatientMedicationsService) => s.drugList(principal, ID),
      (s: PatientMedicationsService) => s.searchDrugs(principal, ID, { q: 'hy', limit: 7 }),
      (s: PatientMedicationsService) => s.resolveDrug(principal, ID, '991002'),
    ])
      await expect(call(service(null))).rejects.toThrow('The verified medication drug list is not installed.');
  });
  it('keeps the 503 a service-unavailable, not a not-found', async () => {
    try {
      await service(null).drugList(principal, ID);
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).getStatus()).toBe(503);
    }
  });
});
