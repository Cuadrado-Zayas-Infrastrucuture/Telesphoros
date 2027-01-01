import { z } from 'zod';
import {
  ehrSourceSchema,
  ehrLookupResultSchema,
  ehrConfirmSchema,
  ehrLinkSchema,
  ehrImportSchema,
  ehrImportResultSchema,
  type EhrLink,
  type EhrConfirm,
  patientDemographicsInputSchema,
  type PatientDto,
  type PatientMedicationDto,
} from '@telesphoros/shared-types';
import { SubmitError, searchPatients, type ApiFetch } from './api';
import { getPatient, getDemographics } from './patientDemographics';
import { readDrugList, resolveDrug } from './drugList';
import { readGroupMedications } from './patientMedications';

// A deliberately small synthetic R4 collection. Never resolve a reference outside this file.
const rxnorm = 'http://www.nlm.nih.gov/research/umls/rxnorm';
const tag = { system: 'https://telesphoros.app/intake', code: 'synthetic' };
const id = z.string().regex(/^[A-Za-z0-9.-]{1,64}$/);
const text = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => value === value.trim());
// Only structured fields participate in reconciliation. Never render imported narrative markup.
const narrative = z.strictObject({ status: z.literal('generated'), div: z.string().max(4096) }).optional();
const patient = z.strictObject({
  text: narrative,
  resourceType: z.literal('Patient'),
  id,
  active: z.literal(true).optional(),
  name: z.tuple([z.strictObject({ use: z.literal('official').optional(), family: text, given: z.array(text).min(1).max(5) })]),
  birthDate: z.string(),
  gender: z.enum(['female', 'male', 'other', 'unknown']).optional(),
});
const request = z.strictObject({
  text: narrative,
  resourceType: z.literal('MedicationRequest'),
  id,
  status: z.enum(['active', 'on-hold', 'cancelled', 'completed', 'entered-in-error', 'stopped', 'draft', 'unknown']),
  intent: z.enum(['proposal', 'plan', 'order', 'original-order', 'reflex-order', 'filler-order', 'instance-order', 'option']),
  doNotPerform: z.boolean().optional(),
  subject: z.strictObject({ reference: text }),
  medicationCodeableConcept: z.strictObject({
    text: text.optional(),
    coding: z
      .array(z.strictObject({ system: text, code: text, display: text.optional() }))
      .max(8)
      .optional(),
  }),
});
const bundle = z.strictObject({
  resourceType: z.literal('Bundle'),
  type: z.literal('collection'),
  meta: z.strictObject({ tag: z.tuple([z.strictObject({ system: z.literal(tag.system), code: z.literal(tag.code) })]) }),
  timestamp: z.iso.datetime({ offset: true }),
  entry: z
    .array(
      z.strictObject({
        fullUrl: z
          .string()
          .max(512)
          .regex(/^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?(?:\/[a-zA-Z0-9_-]+)*\/(Patient|MedicationRequest)\/[A-Za-z0-9.-]+$/),
        resource: z.discriminatedUnion('resourceType', [patient, request]),
      }),
    )
    .min(1)
    .max(31),
});

export function parseIntake(value: unknown) {
  const file = bundle.parse(value);
  const base = file.entry[0]!.fullUrl.split('/').slice(0, -2).join('/');
  if (file.entry.some(({ resource, fullUrl }) => fullUrl !== `${base}/${resource.resourceType}/${resource.id}`)) throw new Error('Inconsistent references');
  const resources = file.entry.map((entry) => entry.resource);
  const people = resources.filter((r) => r.resourceType === 'Patient');
  const person = people[0];
  const orders = resources.filter((r) => r.resourceType === 'MedicationRequest');
  if (
    !person ||
    people.length !== 1 ||
    orders.length > 30 ||
    new Set(orders.map((r) => r.id)).size !== orders.length ||
    orders.some((r) => r.subject.reference !== `Patient/${person.id}`)
  )
    throw new Error('Inconsistent collection');
  const [name] = person.name;
  // Administrative gender is not a clinical sex field. Never infer sex or ethnicity.
  const identity = patientDemographicsInputSchema.parse({ givenName: name.given.join(' '), familyName: name.family, dateOfBirth: person.birthDate });
  return {
    identity,
    source: ehrSourceSchema.parse({ synthetic: true, endpoint: base, patient: person.id }),
    timestamp: file.timestamp,
    orders: orders.map((order) => {
      const concept = order.medicationCodeableConcept;
      const codes = concept.coding?.filter((c) => c.system === rxnorm) ?? [];
      const code = concept.coding?.length === 1 && codes.length === 1 && /^[1-9][0-9]{0,15}$/.test(codes[0]!.code) ? codes[0]!.code : null;
      const name = concept.text ?? codes[0]?.display ?? concept.coding?.[0]?.display ?? 'Unnamed medication';
      return {
        id: order.id,
        intent: order.intent,
        doNotPerform: order.doNotPerform,
        name,
        display: codes[0]?.display,
        code,
        status: order.doNotPerform ? 'Do not perform' : order.status,
        ordered: order.intent === 'order' && !order.doNotPerform && order.status === 'active',
      };
    }),
  };
}
export type Intake = ReturnType<typeof parseIntake>;
const exampleText = (sentence: string) => ({ status: 'generated', div: `<div xmlns="http://www.w3.org/1999/xhtml">${sentence}</div>` });
export const sampleCollection = {
  resourceType: 'Bundle',
  type: 'collection',
  meta: { tag: [tag] },
  timestamp: '2026-12-20T14:00:00Z',
  entry: [
    {
      fullUrl: 'https://synthetic.example/fhir/Patient/ExampleA',
      resource: {
        resourceType: 'Patient',
        id: 'ExampleA',
        text: exampleText('Synthetic patient Elena Rivera, born 1962-05-08.'),
        name: [{ given: ['Elena'], family: 'Rivera' }],
        birthDate: '1962-05-08',
      },
    },
    ...[
      ['Clopidogrel', '32968', 'active'],
      ['Simvastatin', '36567', 'active'],
      ['Metformin', '6809', 'active'],
      ['Outside medication', '', 'active'],
      ['Sertraline', '36437', 'stopped'],
    ].map(([name, code, status], i) => ({
      fullUrl: 'https://synthetic.example/fhir/MedicationRequest/order-' + i,
      resource: {
        resourceType: 'MedicationRequest',
        id: 'order-' + i,
        text: exampleText(`Synthetic medication order for ${name}, ${status}.`),
        intent: 'order',
        status,
        subject: { reference: 'Patient/ExampleA' },
        medicationCodeableConcept: { text: name, ...(code ? { coding: [{ system: rxnorm, code, display: name }] } : {}) },
      },
    })),
  ],
};

export async function readIdentity(api: ApiFetch, chart: PatientDto, signal?: AbortSignal, expectedRoot: string | null = null) {
  const [patient, read] = await Promise.all([getPatient(api, chart.id, signal), getDemographics(api, chart.id, undefined, signal)]);
  if (
    patient.id !== chart.id ||
    patient.label !== chart.label ||
    (patient.mergedInto ?? null) !== expectedRoot ||
    read.kind !== 'found' ||
    read.value.patientId !== chart.id ||
    !read.value.current
  )
    throw new Error('Identity unavailable');
  return read.value;
}
export function sameIdentity(source: Intake, local: Awaited<ReturnType<typeof readIdentity>>) {
  const { givenName, familyName, dateOfBirth } = source.identity;
  return givenName === local.givenName && familyName === local.familyName && dateOfBirth === local.dateOfBirth;
}

// Only the clinician's local chart code goes through the roster search. Never send a FHIR ID, name or date.
export async function findIntakeChart(api: ApiFetch, label: string, signal: AbortSignal) {
  const result = await searchPatients(api, label, 1, signal);
  if (result.meta.total !== result.data.length || result.meta.totalPages > 1) throw new Error('Incomplete search');
  const matches = result.data.filter((p) => p.label.toLowerCase() === label.toLowerCase());
  if (result.data.some((p) => !p.label.toLowerCase().includes(label.toLowerCase()))) throw new Error('Unfiltered search');
  if (matches.length > 1 || matches.some((p) => p.mergedInto)) throw new Error('Ambiguous chart');
  const chart = matches[0];
  if (!chart) return null;
  return { chart, local: await readIdentity(api, chart, signal) };
}

export function classifyOrder(source: Intake, order: Intake['orders'][number], current: PatientMedicationDto[]) {
  if (!order.ordered) return 'Not an active order';
  if (!order.code) return 'Needs a verified code';
  if (source.orders.filter((r) => r.code === order.code).length > 1) return 'Multiple orders for this code';
  const existing = current.filter((r) => r.rxcui === order.code);
  if (existing.some((r) => r.status === 'stopped')) return 'Stopped in chart';
  if (existing.length) return 'Already in chart';
  return null;
}

export async function checkedMedications(api: ApiFetch, chart: PatientDto, source: Intake, version: number, signal?: AbortSignal) {
  const [local, group] = await Promise.all([readIdentity(api, chart, signal), readGroupMedications(api, chart.id, signal)]);
  if (local.version !== version || !sameIdentity(source, local)) throw new Error('Review changed');
  return group;
}

export async function reconciliation(api: ApiFetch, chart: PatientDto, source: Intake, version: number, signal: AbortSignal) {
  const { items: current, labels } = await checkedMedications(api, chart, source, version, signal);
  const list = await readDrugList(api, chart.id);
  if (list === 'unavailable') throw new Error('List unavailable');
  const rows = [];
  for (const order of source.orders) {
    if (signal.aborted) throw new Error('Cancelled');
    const reason = classifyOrder(source, order, current);
    const verified = !reason && order.code ? await resolveDrug(api, chart.id, order.code) : null;
    const available = verified && verified.rxcui === order.code;
    const consistent =
      available &&
      [order.name, order.display].every((name) => !name || name.toLowerCase() === verified.name.toLowerCase() || name.toLowerCase() === verified.displayName.toLowerCase());
    rows.push({
      ...order,
      verified: available ? verified.displayName : null,
      reason: reason ?? (!available ? 'Code not in verified list' : consistent ? null : 'Name and code disagree'),
      requestId: crypto.randomUUID(),
    });
  }
  return { rows, current, labels, listVersion: list.version };
}

async function postIntake(api: ApiFetch, path: 'lookup' | 'confirm' | 'import', body: unknown, signal: AbortSignal): Promise<unknown> {
  const response = await api('/api/v1/ehr-intake/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!response.ok) throw new SubmitError('Unable to verify the import.', response.status);
  return response.json();
}

type LocalIdentity = Awaited<ReturnType<typeof readIdentity>>;
export type IntakeMatch = {
  chart: PatientDto;
  local: LocalIdentity;
  merged?: { label: string; local: LocalIdentity; replace: EhrLink & { mergeDecisionId: string } };
};

export async function lookupIntake(api: ApiFetch, input: Intake, signal: AbortSignal): Promise<IntakeMatch | null> {
  const result = ehrLookupResultSchema.parse(await postIntake(api, 'lookup', input.source, signal));
  if (!result.patientId) return null;
  const linked = await getPatient(api, result.patientId, signal);
  if (linked.id !== result.patientId) throw new Error('Unavailable link');
  if (!('mergedInto' in result)) return { chart: linked, local: await readIdentity(api, linked, signal) };
  if (linked.mergedInto !== result.mergedInto || linked.id === result.mergedInto) throw new Error('Merge changed');
  const chart = await getPatient(api, result.mergedInto, signal);
  if (chart.id !== result.mergedInto || chart.mergedInto) throw new Error('Merge changed');
  const [local, original] = await Promise.all([readIdentity(api, chart, signal), readIdentity(api, linked, signal, chart.id)]);
  return {
    chart,
    local,
    merged: { label: linked.label, local: original, replace: { patientId: linked.id, version: original.version, linkId: result.linkId, mergeDecisionId: result.mergeDecisionId } },
  };
}

export async function confirmIntake(api: ApiFetch, input: Intake, target: EhrConfirm['target'], signal: AbortSignal) {
  const { givenName, familyName, dateOfBirth } = input.identity;
  const body = ehrConfirmSchema.parse({ source: input.source, identity: { givenName, familyName, dateOfBirth }, target });
  const link = ehrLinkSchema.parse(await postIntake(api, 'confirm', body, signal));
  if ('patientId' in target && target.replace?.linkId === link.linkId) throw new Error('Link unchanged');
  const chart = await getPatient(api, link.patientId, signal);
  if (chart.id !== link.patientId || chart.mergedInto || ('patientId' in target ? target.patientId !== chart.id || link.version !== target.version : chart.label !== target.label))
    throw new Error('Identity changed');
  const local = await readIdentity(api, chart, signal);
  if (!sameIdentity(input, local) || local.version !== link.version) throw new Error('Identity changed');
  return { chart, version: link.version, linkId: link.linkId };
}

export async function importOrders(api: ApiFetch, input: Intake, link: EhrLink, listVersion: string, requestId: string, selected: Intake['orders'], signal: AbortSignal) {
  const orders = selected.map(({ id, code, name, display, status, intent, doNotPerform }) => ({ id, rxcui: code, name, display, status, intent, doNotPerform }));
  const body = ehrImportSchema.parse({ ...link, source: input.source, exportedAt: input.timestamp, listVersion, requestId, orders });
  const result = ehrImportResultSchema.parse(await postIntake(api, 'import', body, signal));
  if (result.added !== orders.length) throw new Error('Unexpected receipt');
  return result;
}
