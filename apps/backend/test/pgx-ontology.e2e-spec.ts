import type { NestExpressApplication } from '@nestjs/platform-express';
import { ALLOWLISTED_PGX_GENES } from '@telesphoros/fhir-utils';
import { BUNDLED_THERAPEUTIC_CLASSES } from '@telesphoros/shared-types';
import request from 'supertest';
import { createTestApp } from './helpers/app';
import { bearer, signToken } from './helpers/tokens';

describe('PGx ontology HTTP contract (/api/v1/pgx-ontology)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  const tokenWith = (roles: string[]) => signToken({ sub: 'pgx-ontology-tester', roles, tenant: 'tenant-pgx-ontology' });

  it('requires authentication on both overview and lookup routes', async () => {
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology').expect(401);
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup').expect(401);
  });

  it('forbids admin-only and no-role callers', async () => {
    const adminToken = await tokenWith(['admin']);
    const noRoleToken = await tokenWith([]);

    await request(app.getHttpServer()).get('/api/v1/pgx-ontology').set(bearer(adminToken)).expect(403);
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup').set(bearer(adminToken)).expect(403);
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology').set(bearer(noRoleToken)).expect(403);
  });

  it.each(['reader', 'clinician', 'reviewer'] as const)('allows clinical role %s to read ontology overview and filtered lookup', async (role) => {
    const token = await tokenWith([role]);

    const overviewRes = await request(app.getHttpServer()).get('/api/v1/pgx-ontology').set(bearer(token)).expect(200);
    expect(overviewRes.body.counts.allowlistedGenes).toBe(ALLOWLISTED_PGX_GENES.length);
    expect(overviewRes.body.counts.therapeuticClasses).toBe(BUNDLED_THERAPEUTIC_CLASSES.length);

    const lookupRes = await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?therapeuticClass=antiplatelets-p2y12&gene=CYP2C19').set(bearer(token)).expect(200);
    expect(lookupRes.body.therapeuticClasses.map((c: { id: string }) => c.id)).toEqual(['antiplatelets-p2y12']);
  });

  it('accepts valid rxcui and indicationSystem query parameters and rejects malformed ones with 400', async () => {
    const readerToken = await tokenWith(['reader']);
    const validNumeric = await request(app.getHttpServer())
      .get('/api/v1/pgx-ontology/lookup?rxcui=32968&indicationSystem=snomed&indicationCode=415070008')
      .set(bearer(readerToken))
      .expect(200);
    expect(validNumeric.body.query).toEqual({ rxcui: '32968', indicationSystem: 'snomed', indicationCode: '415070008' });

    const validSynthetic = await request(app.getHttpServer())
      .get('/api/v1/pgx-ontology/lookup?rxcui=syn-rxcui-clopidogrel&indicationSystem=icd10')
      .set(bearer(readerToken))
      .expect(200);
    expect(validSynthetic.body.query).toEqual({ rxcui: 'syn-rxcui-clopidogrel', indicationSystem: 'icd10' });

    await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?unexpected=1').set(bearer(readerToken)).expect(400);
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?population=invalid').set(bearer(readerToken)).expect(400);
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?rxcui=clopidogrel').set(bearer(readerToken)).expect(400);
    await request(app.getHttpServer()).get('/api/v1/pgx-ontology/lookup?indicationSystem=loinc').set(bearer(readerToken)).expect(400);
  });
});
