import crypto from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { LabOrdersRepository } from '../src/lab-orders/lab-orders.repository';
import type { LabOrderDto, LabOrderRecord } from '../src/lab-orders/lab-orders.schemas';
import { LabOrdersService } from '../src/lab-orders/lab-orders.service';
import { createTestApp } from './helpers/app';
import { bearer, signToken } from './helpers/tokens';

// Spec 066 S1: the open lab orders of an organization. Runs on the in-memory store and, with TEST_STORAGE=postgres, on PostgreSQL 16, so both
// repositories answer to the same hand-written expectations. Invented orders only.

let app: NestExpressApplication;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(async () => {
  await app.close();
});

const BASE = '/api/v1/lab-orders';
const HOUR = 3_600_000;
const clinician = (tenant: string, sub = `${tenant}-clinician`) => signToken({ sub, tenant, roles: ['clinician'] });
const get = async (token: string, query = '') => request(app.getHttpServer()).get(`${BASE}${query}`).set(bearer(token));

/** A patient of the organization, made through the API so the organization and the person exist in the database too. */
async function patientOf(token: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/patients')
    .set(bearer(token))
    .send({ label: `SYN-${crypto.randomUUID().slice(0, 8)}` });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

/** Stores one order as it would be after its history: `POST /lab-orders` can only make a new, submitted one. */
async function store(tenantId: string, patientId: string, over: Partial<LabOrderRecord> & { submittedMs?: number } = {}): Promise<LabOrderRecord> {
  const { submittedMs = Date.now(), ...fields } = over;
  const at = new Date(submittedMs).toISOString();
  const id = fields.id ?? crypto.randomUUID();
  return app.get(LabOrdersRepository).createOrder({
    id,
    tenantId,
    patientId,
    createdBy: `${tenantId}-clinician`,
    orderNumber: `ORD-SYN-${id}`,
    fillerOrderNumber: null,
    channel: 'fhir-r4',
    status: 'submitted',
    panelCode: 'SYN-PANEL',
    panelDisplay: 'Synthetic panel',
    targetGenes: ['CYP2C19'],
    specimenType: 'saliva',
    priority: 'routine',
    tatTier: 'rapid-24h',
    consentRecordId: 'syn-consent',
    assayManifestId: null,
    outboundPayloadSha256: 'a'.repeat(64),
    linkedReportId: null,
    tatBreachedAt: null,
    submittedAt: at,
    resultedAt: null,
    createdAt: at,
    updatedAt: at,
    ...fields,
  });
}

describe('open lab orders', () => {
  it('A1: a late open order is listed and counted behind 30 newer resulted orders', async () => {
    const tenant = 'tenant-open-a1';
    const token = await clinician(tenant);
    const patientId = await patientOf(token);
    const now = Date.now();
    const late = await store(tenant, patientId, { submittedMs: now - 30 * HOUR });
    for (let i = 0; i < 30; i++) {
      const at = now - (29 - i * 0.5) * HOUR;
      await store(tenant, patientId, { submittedMs: at, status: 'resulted', resultedAt: new Date(at + HOUR).toISOString() });
    }

    // The defect: the newest 25, which is what Home read, do not hold the late order.
    const newest = await get(token, '?limit=25');
    expect(newest.status).toBe(200);
    expect((newest.body.data as { id: string }[]).map((o) => o.id)).not.toContain(late.id);

    const open = await get(token, '?open=true&limit=5');
    expect(open.status).toBe(200);
    expect((open.body.data as { id: string }[]).map((o) => o.id)).toEqual([late.id]);
    expect(open.body.data[0].slaStatus).toBe('breached');
    expect(open.body.meta).toEqual({ total: 1, limit: 5, offset: 0, counts: { attention: 0, lateOrAtRisk: 1, onTrack: 0, notSubmitted: 0 } });
  });

  it('answers a call without the new parameters as before: newest first, any status, and nothing but `data`', async () => {
    const tenant = 'tenant-open-before';
    const token = await clinician(tenant);
    const patientId = await patientOf(token);
    const now = Date.now();
    const older = await store(tenant, patientId, { submittedMs: now - 3 * HOUR });
    const resulted = await store(tenant, patientId, { submittedMs: now - 2 * HOUR, status: 'resulted', resultedAt: new Date(now).toISOString() });
    const failed = await store(tenant, patientId, { submittedMs: now - HOUR, status: 'failed' });

    for (const query of ['', '?open=false', '?mine=false']) {
      const res = await get(token, query);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(['data']);
      expect((res.body.data as LabOrderDto[]).map((o) => o.id)).toEqual([failed.id, resulted.id, older.id]);
    }
    const byStatus = await get(token, '?status=resulted');
    expect(Object.keys(byStatus.body)).toEqual(['data']);
    expect((byStatus.body.data as LabOrderDto[]).map((o) => o.id)).toEqual([resulted.id]);
    const second = await get(token, '?limit=1&offset=1');
    expect(Object.keys(second.body)).toEqual(['data']);
    expect((second.body.data as LabOrderDto[]).map((o) => o.id)).toEqual([resulted.id]);
  });

  it.each(['?open=true&status=submitted', '?open=yes', '?mine=1', '?open=true&offset=-1', '?offset=1.5', '?open=true&createdBy=someone-else'])('refuses %s', async (query) => {
    const res = await get(await clinician('tenant-open-refused'), query);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('is read by clinicians and reviewers only', async () => {
    const tenant = 'tenant-open-roles';
    for (const [role, status] of [
      ['clinician', 200],
      ['reviewer', 200],
      ['reader', 403],
      ['admin', 403],
    ] as const)
      expect([role, (await get(await signToken({ sub: `roles-${role}`, tenant, roles: [role] }), '?open=true')).status]).toEqual([role, status]);
  });

  it('`mine` keeps only what the caller ordered, with and without `open`, and counts only that', async () => {
    const tenant = 'tenant-open-mine';
    const token = await clinician(tenant);
    const patientId = await patientOf(token);
    const mine = await store(tenant, patientId);
    const other = await store(tenant, patientId, { createdBy: 'another-clinician' });
    const all = await get(token, '?open=true');
    expect((all.body.data as LabOrderDto[]).map((o) => o.id).sort()).toEqual([mine.id, other.id].sort());
    const open = await get(token, '?open=true&mine=true');
    expect((open.body.data as LabOrderDto[]).map((o) => o.id)).toEqual([mine.id]);
    expect(open.body.meta.total).toBe(1);
    expect(((await get(token, '?mine=true')).body.data as LabOrderDto[]).map((o) => o.id)).toEqual([mine.id]);
  });

  it('A2: the group and slaStatus agree at each boundary of each tier', async () => {
    const tenant = 'tenant-open-a2';
    const patientId = await patientOf(await clinician(tenant));
    const nowMs = Date.parse('2026-12-01T12:00:00.000Z');
    const expected = new Map<string, [group: string, slaStatus: string]>();
    const add = async (elapsedMs: number, group: string, slaStatus: string, over: Partial<LabOrderRecord> = {}) =>
      expected.set((await store(tenant, patientId, { submittedMs: nowMs - Math.round(elapsedMs), ...over })).id, [group, slaStatus]);
    for (const [tatTier, hours] of [
      ['rapid-24h', 24],
      ['expedited-48h', 48],
      ['standard-5d', 120],
    ] as const) {
      await add(hours * 0.749 * HOUR, 'onTrack', 'on-track', { tatTier });
      await add(hours * 0.75 * HOUR, 'lateOrAtRisk', 'at-risk', { tatTier });
      await add(hours * 0.999 * HOUR, 'lateOrAtRisk', 'at-risk', { tatTier });
      await add(hours * HOUR, 'lateOrAtRisk', 'breached', { tatTier });
    }
    for (const status of ['specimen-received', 'in-progress'] as const) await add(HOUR, 'onTrack', 'on-track', { status });
    // The sweep job has stamped this one late, whatever the clock says now.
    await add(HOUR, 'lateOrAtRisk', 'breached', { tatBreachedAt: '2026-12-01T11:30:00.000Z' });
    // Neither is timed: a draft was not sent, and a failed order waits for a person.
    await add(200 * HOUR, 'notSubmitted', 'breached', { status: 'draft', submittedAt: null });
    await add(200 * HOUR, 'attention', 'closed', { status: 'failed' });

    expect(await groupsOf(tenant, nowMs)).toEqual(expected);
  });

  it('A2: the group and slaStatus still agree millisecond by millisecond where the hours are rounded', async () => {
    const tenant = 'tenant-open-a2-rounding';
    const patientId = await patientOf(await clinician(tenant));
    const nowMs = Date.parse('2026-12-01T12:00:00.000Z');
    // Hours are rounded to 0.01, so 18 and 24 hours are reached 18 seconds early. Both sides of both edges.
    for (const hours of [18, 24]) for (let ms = -3; ms <= 3; ms++) await store(tenant, patientId, { submittedMs: nowMs - (hours * HOUR - 18_000 + ms) });
    const seen = [...(await groupsOf(tenant, nowMs)).values()];
    expect(seen).toHaveLength(14);
    for (const [group, slaStatus] of seen) expect([group, slaStatus]).toEqual([slaStatus === 'on-track' ? 'onTrack' : 'lateOrAtRisk', slaStatus]);
    expect(new Set(seen.map(([, slaStatus]) => slaStatus))).toEqual(new Set(['on-track', 'at-risk', 'breached']));
  });

  it('orders by group, then the earliest deadline whatever the tier, then id, and pages over that order with the same counts', async () => {
    const tenant = 'tenant-open-order';
    const token = await clinician(tenant);
    const patientId = await patientOf(token);
    const now = Date.now();
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const at = (hoursAgo: number) => ({ submittedMs: now - hoursAgo * HOUR });
    // The ids run against the expected order, except for the two that are due at the same moment. The deadline is the submission plus the tier.
    await store(tenant, patientId, { id: id(1), ...at(1), status: 'draft', submittedAt: null });
    await store(tenant, patientId, { id: id(2), ...at(2), tatTier: 'standard-5d' }); // due in 118 h
    await store(tenant, patientId, { id: id(4), ...at(1), tatTier: 'rapid-24h' }); // due in 23 h
    await store(tenant, patientId, { id: id(3), ...at(1), tatTier: 'rapid-24h' }); // the same moment: by id
    await store(tenant, patientId, { id: id(5), ...at(20), tatTier: 'rapid-24h' }); // at risk, due in 4 h
    await store(tenant, patientId, { id: id(6), ...at(130), tatTier: 'standard-5d' }); // 10 h late
    await store(tenant, patientId, { id: id(7), ...at(40), tatTier: 'rapid-24h' }); // 16 h late
    await store(tenant, patientId, { id: id(8), ...at(1), status: 'failed' });
    await store(tenant, patientId, { ...at(50), status: 'cancelled' });

    const counts = { attention: 1, lateOrAtRisk: 3, onTrack: 3, notSubmitted: 1 };
    const seen: string[] = [];
    for (const offset of [0, 3, 6]) {
      const page = await get(token, `?open=true&limit=3&offset=${offset}`);
      expect(page.body.meta).toEqual({ total: 8, limit: 3, offset, counts });
      seen.push(...(page.body.data as LabOrderDto[]).map((o) => o.id));
    }
    expect(seen).toEqual([8, 7, 6, 5, 3, 4, 2, 1].map(id));
    const past = await get(token, '?open=true&limit=3&offset=9');
    expect(past.body).toEqual({ data: [], meta: { total: 8, limit: 3, offset: 9, counts } });
  });

  it("A3: another organization's orders are neither listed nor counted, by any parameter", async () => {
    const [tenantA, tenantB] = ['tenant-open-a3-a', 'tenant-open-a3-b'];
    const [tokenA, tokenB] = [await clinician(tenantA, 'same-name'), await clinician(tenantB, 'same-name-b')];
    const [patientA, patientB] = [await patientOf(tokenA), await patientOf(tokenB)];
    const ours = await store(tenantA, patientA, { createdBy: 'same-name' });
    // The same author name in the other organization: `mine` must not reach across.
    for (const status of ['submitted', 'draft', 'failed'] as const) await store(tenantB, patientB, { createdBy: 'same-name', status, submittedMs: Date.now() - 30 * HOUR });
    for (const query of ['?open=true', '?open=true&mine=true']) {
      const res = await get(tokenA, query);
      expect((res.body.data as LabOrderDto[]).map((o) => o.id)).toEqual([ours.id]);
      expect(res.body.meta).toEqual({ total: 1, limit: 25, offset: 0, counts: { attention: 0, lateOrAtRisk: 0, onTrack: 1, notSubmitted: 0 } });
    }
    const theirs = await get(tokenA, `?open=true&patientId=${patientB}`);
    expect(theirs.body.data).toEqual([]);
    expect(theirs.body.meta.total).toBe(0);
  });
});

/** Each open order's group, read from its place in the list and the counts, beside its own slaStatus, as of `nowMs`. */
async function groupsOf(tenant: string, nowMs: number): Promise<Map<string, [group: string, slaStatus: string]>> {
  const { data, meta } = await app.get(LabOrdersService).listOrders(tenant, { open: true, limit: 100 }, undefined, nowMs);
  const { attention, lateOrAtRisk, onTrack, notSubmitted } = meta!.counts;
  const groups = [
    ...Array<string>(attention).fill('attention'),
    ...Array<string>(lateOrAtRisk).fill('lateOrAtRisk'),
    ...Array<string>(onTrack).fill('onTrack'),
    ...Array<string>(notSubmitted).fill('notSubmitted'),
  ];
  expect(groups).toHaveLength(data.length);
  return new Map(data.map((order, i) => [order.id, [groups[i]!, order.slaStatus]]));
}
