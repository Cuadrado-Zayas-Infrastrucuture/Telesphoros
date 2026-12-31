import { describe, expect, it } from 'vitest';
import type { PatientMedicationDto } from '@telesphoros/shared-types';
import { classifyOrder, parseIntake, sampleCollection, findIntakeChart } from './ehrIntake';

const file = () => JSON.parse(JSON.stringify(sampleCollection));
describe('Synthetic EHR intake', () => {
  it('accepts the sample and leaves sex and ethnicity unset', () => {
    const sample = file();
    sample.entry[0].resource.gender = 'female';
    const intake = parseIntake(sample);
    expect(intake.identity).toMatchObject({ sex: null, ethnicity: null });
    expect(intake.orders).toHaveLength(5);
  });
  it('rejects missing tags, ambiguous references, altered identifiers and unreviewed extensions', () => {
    for (const change of [
      (v: ReturnType<typeof file>) => delete v.meta,
      (v: ReturnType<typeof file>) => v.entry.push(v.entry[0]),
      (v: ReturnType<typeof file>) => (v.entry[1].resource.subject.reference = 'Patient/exampleA'),
      (v: ReturnType<typeof file>) => (v.entry[1].fullUrl = 'https://unrelated.invalid/MedicationRequest/order-0'),
      (v: ReturnType<typeof file>) => delete v.entry[0].fullUrl,
      (v: ReturnType<typeof file>) => (v.entry[2].resource.modifierExtension = [{}]),
      (v: ReturnType<typeof file>) => (v.entry[0].resource.birthDate = '1980-02'),
      (v: ReturnType<typeof file>) => (v.entry[1].resource.status = ' active '),
    ]) {
      const candidate = file();
      change(candidate);
      expect(() => parseIntake(candidate)).toThrow();
    }
  });
  it('holds duplicate, negative, ambiguous and unmapped orders, and leaves stopped and existing entries alone', () => {
    const candidate = file();
    candidate.entry[1].resource.doNotPerform = true;
    candidate.entry[2].resource.medicationCodeableConcept.coding.push({ system: 'urn:other', code: '42' });
    const source = parseIntake(candidate);
    const reasons = source.orders.map((order) => classifyOrder(source, order, []));
    expect(reasons).toEqual(['Not an active order', 'Needs a verified code', null, 'Needs a verified code', 'Not an active order']);
    const med = source.orders[2]!;
    expect(classifyOrder({ ...source, orders: [med, med] }, med, [])).toMatch(/Multiple/);
    for (const status of ['active', 'stopped']) {
      const current = [{ rxcui: med.code, status }] as PatientMedicationDto[];
      expect(classifyOrder(source, med, current)).toMatch(status === 'active' ? /Already/ : /Stopped/);
    }
  });
  it('cannot offer creation when search is unavailable or incomplete', async () => {
    for (const response of [new Response(null, { status: 503 }), Response.json({ data: [], meta: { page: 1, pageSize: 20, total: 40, totalPages: 2 } })]) {
      await expect(findIntakeChart(async () => response, 'SYN-004', new AbortController().signal)).rejects.toThrow();
    }
  });
});
