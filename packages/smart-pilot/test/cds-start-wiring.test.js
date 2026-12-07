import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createPilotApp, loadOptionalCdsResolver } from '../src/pilot-app.js';

const ORIGIN = 'http://127.0.0.1:8767';
const HOST = '127.0.0.1:8767';

const REGISTRATION = {
  tenantId: 'synthetic-office',
  issuer: 'http://127.0.0.1:9001/fhir',
  oidcIssuer: 'http://127.0.0.1:9001',
  clientId: 'syn-client',
  authorizationEndpoint: 'http://127.0.0.1:9001/authorize',
  tokenEndpoint: 'http://127.0.0.1:9001/token',
  jwksUri: 'http://127.0.0.1:9001/jwks',
  patients: [{ fhirId: 'syn-p1', patientId: 'pat_aaaaaaaaaaaaaaaaaaaaaaaa', consent: false, interpretable: false }],
};

const tempDirs = [];
afterAll(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'telesphoros-cds-start-'));
  tempDirs.push(dir);
  return dir;
}

describe('opt-in CDS Hooks wiring in smart-pilot app', () => {
  it('refuses cds-resolver.json with group/other readable permissions (0o644) and returns undefined when absent', () => {
    const dir = makeTempDir();
    expect(loadOptionalCdsResolver(dir)).toBeUndefined();

    const runtimeDir = path.join(dir, 'openemr', '.runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    const cfgPath = path.join(runtimeDir, 'cds-resolver.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ mode: 'stored-synthetic-cds' }), { mode: 0o644 });
    fs.chmodSync(cfgPath, 0o644);
    expect(() => loadOptionalCdsResolver(dir)).toThrow('CDS resolver credentials require private file permissions');
  });

  it('mounts /cds-services when cdsResolver is configured while keeping /auth/fhir/pilot/* read-only (405 on POST)', async () => {
    const dist = makeTempDir();
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Synthetic</title>');

    const app = createPilotApp({
      origin: ORIGIN,
      registration: REGISTRATION,
      dist,
      cdsResolver: async () => [],
    });

    // CDS Hooks discovery & POST work
    const discovery = await request(app).get('/cds-services').set('Host', HOST).expect(200);
    expect(discovery.body.services[0].id).toBe('telesphoros-pgx-order-select');

    // Existing SMART pilot routes remain strictly read-only (405 on POST)
    await request(app).post('/auth/fhir/pilot/evidence').set('Host', HOST).expect(405, { error: 'read_only_pilot' });
  });

  it('does not mount /cds-services when cdsResolver is omitted', async () => {
    const dist = makeTempDir();
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Synthetic</title>');

    const app = createPilotApp({
      origin: ORIGIN,
      registration: REGISTRATION,
      dist,
    });

    await request(app).post('/cds-services/telesphoros-pgx-order-select').set('Host', HOST).send({}).expect(405, { error: 'read_only_pilot' });
  });
});
