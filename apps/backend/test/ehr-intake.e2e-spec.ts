import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { BUNDLED_DRUG_LIST } from '@telesphoros/shared-types/drug-list-data';
import { LedgerVerifier } from '../src/ledger/verifier';
import { createTestApp, usingPostgres } from './helpers/app';
import { createEphemeralDatabase, type EphemeralDatabase } from './helpers/database';
import { LabPipeline, type Person } from './helpers/lab-pipeline';
import { bearer } from './helpers/tokens';

const source = { synthetic: true, endpoint: 'https://synthetic.example/fhir', patient: 'ExampleA' };
const identity = { givenName: 'Synthetic', familyName: 'Example', dateOfBirth: '1962-05-08' };
const orders = [
  { id: 'first', rxcui: '32968', name: 'Clopidogrel' },
  { id: 'second', rxcui: '36567', name: 'Simvastatin' },
].map((x) => ({ ...x, status: 'active', intent: 'order' }));
const batch = (link: object) => ({ source, ...link, orders, exportedAt: '2026-12-20T14:00:00Z', listVersion: BUNDLED_DRUG_LIST!.version, requestId: randomUUID() });
(usingPostgres() ? describe : describe.skip)('synthetic EHR intake', () => {
  let db: EphemeralDatabase, app: NestExpressApplication, lab: LabPipeline, who: Person, verifier: LedgerVerifier;
  beforeAll(async () => {
    db = await createEphemeralDatabase();
    app = await createTestApp({ postgresUrl: db.appUrl, medicationWrites: 'enabled' });
    verifier = LedgerVerifier.connect(db.verifierUrl);
  }, 60000);
  beforeEach(async () => {
    lab = new LabPipeline(app, db.adminUrl);
    who = await lab.person('SYN-clinician', ['clinician']);
  });
  afterAll(async () => {
    await verifier?.close();
    await app?.close();
    await db?.drop();
  });
  const post = (path: string, input: object, user = who) =>
    lab
      .api()
      .post('/api/v1/ehr-intake/' + path)
      .set(bearer(user.token))
      .send(input);
  const create = (label = 'SYN-100') => post('confirm', { source, identity, target: { label } });
  const count = (table: string) => lab.count(table, 'tenant_id=$1', [lab.tenant]);
  it('resolves by exact source across sessions, refuses duplicate creation and separates tenants, case and endpoints', async () => {
    const both = await Promise.all([create(), create('SYN-101')]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 409]);
    const linked = both.find((x) => x.status === 200)!.body;
    expect(await count('patients')).toBe(1);
    expect(await count('patient_demographics')).toBe(1);
    const colleague = await lab.person('SYN-other', ['clinician']);
    expect((await post('lookup', source, colleague).expect(200)).body).toEqual({ patientId: linked.patientId });
    for (const ref of [
      { ...source, patient: 'exampleA' },
      { ...source, endpoint: 'https://synthetic.example/other' },
    ])
      expect((await post('lookup', ref).expect(200)).body).toEqual({ patientId: null });
    const outside = await lab.person('SYN-outside', ['clinician'], 'other-tenant');
    expect((await post('lookup', source, outside).expect(200)).body).toEqual({ patientId: null });
    await post('import', batch(linked), outside).expect(409);
    await post('lookup', source, await lab.person('SYN-review', ['reviewer'])).expect(403);
    await post('confirm', { source, identity: { ...identity, givenName: 'Other' }, target: { patientId: linked.patientId, version: 1 } }).expect(409);
  });
  it('holds an in-flight import after a clinician withdraws the source link', async () => {
    const link = (await create().expect(200)).body;
    await lab
      .api()
      .delete('/api/v1/patients/' + link.patientId + '/identifiers/' + link.linkId)
      .set(bearer(who.token))
      .expect(204);
    expect((await post('lookup', source).expect(200)).body).toEqual({ patientId: null });
    await post('import', batch(link)).expect(409);
    expect(await count('patient_medications')).toBe(0);
  });
  it('commits a batch once across concurrent clinicians, replays a lost response, retains provenance and refuses changed content', async () => {
    const link = (await create().expect(200)).body;
    const a = batch(link),
      b = batch(link);
    const other = await lab.person('SYN-other', ['clinician']);
    const results = await Promise.all([post('import', a), post('import', b, other)]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const [body, actor] = results[0]!.status === 200 ? ([a, who] as const) : ([b, other] as const);
    expect((await post('import', body, actor).expect(200)).body).toEqual({ added: 2, replayed: true });
    await post('import', { ...body, orders: orders.slice(0, 1) }, actor).expect(409);
    expect(await count('patient_medications')).toBe(2);
    expect(
      await lab.count('patient_medications', 'tenant_id=$1 AND ehr_link_id=$2 AND ehr_batch_id=$3 AND octet_length(ehr_order_digest)=32', [
        lab.tenant,
        link.linkId,
        body.requestId,
      ]),
    ).toBe(2);
    expect(await verifier.verify(lab.tenant)).toMatchObject({ status: 'ok', eventsChecked: 3, failures: [] });
  });
  it('rolls back when a later order is already recorded and rejects changed identity, invalid orders and spoofed origin', async () => {
    const link = (await create().expect(200)).body;
    await post('import', { ...batch(link), orders: orders.slice(1) }).expect(200);
    await post('import', batch(link)).expect(409);
    await post('import', { ...batch(link), version: 2 }).expect(409);
    await post('import', { ...batch(link), orders: [{ ...orders[0], name: 'Wrong' }] }).expect(409);
    await post('import', { ...batch(link), orders: [{ ...orders[0], status: 'stopped' }] }).expect(400);
    await post('lookup', { ...source, synthetic: false }).expect(400);
    expect(await count('patient_medications')).toBe(1);
    expect(await verifier.verify(lab.tenant)).toMatchObject({ status: 'ok', eventsChecked: 2, failures: [] });
  });

  it('rolls back the first insert and its ledger event when the second source order belongs to a different chart', async () => {
    const first = (await create().expect(200)).body;
    await post('import', { ...batch(first), orders: orders.slice(1) }).expect(200);
    const other = { ...source, patient: 'ExampleB' };
    const second = (await post('confirm', { source: other, identity, target: { label: 'SYN-102' } }).expect(200)).body;
    await post('import', { ...batch(second), source: other }).expect(409);
    expect(await count('patient_medications')).toBe(1);
    expect(await verifier.verify(lab.tenant)).toMatchObject({ status: 'ok', eventsChecked: 3, failures: [] });
    const result = await lab
      .api()
      .get('/api/v1/patients/' + first.patientId + '/medications')
      .set(bearer(who.token))
      .expect(200);
    expect(result.body.items[0]).toMatchObject({ ehrExportedAt: '2026-12-20T14:00:00.000Z' });
    expect(JSON.stringify(result.body)).not.toContain('ExampleA');
  });
});
