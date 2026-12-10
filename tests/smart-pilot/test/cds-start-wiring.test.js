import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createPilotApp, loadOptionalCdsResolver, loadOptionalPatientViewResolver } from '../src/pilot-app.js';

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

  it('loads optional cds-patient-view.json with 0o600 permissions, refuses 0o644, and wires patient-view into createPilotApp', async () => {
    const dir = makeTempDir();
    expect(loadOptionalPatientViewResolver(dir)).toBeUndefined();

    const runtimeDir = path.join(dir, 'openemr', '.runtime');
    fs.mkdirSync(runtimeDir, { recursive: true });
    const pvPath = path.join(runtimeDir, 'cds-patient-view.json');
    const cfg = {
      mode: 'synthetic-lcd-gatekeeper',
      lcdRules: [
        {
          ruleId: 'moldx-cardio-clopidogrel-cyp2c19',
          lcdPolicyId: 'cms-moldx-pgx-2026-v1',
          clinicalDomain: 'cardiology-antiplatelet',
          requiredGenes: ['CYP2C19'],
          triggerMedicationRxcuis: ['32968'],
          qualifyingIcd10Prefixes: ['I21.'],
          cptCodes: ['81225'],
          panelCode: 'TF-OA158-ACUTE-PGX',
          panelDisplay: 'Synthetic Acute PGx Panel (CYP2C19)',
          tatTier: 'expedited-48h',
          attestationTemplate: 'Active diagnosis {icd10} with active RxCUI {rxcui} requires {genes} genotyping per MolDX LCD.',
        },
      ],
      testedGenesByPatient: { 'syn-tested-1': ['CYP2C19'] },
    };

    fs.writeFileSync(pvPath, JSON.stringify(cfg), { mode: 0o644 });
    fs.chmodSync(pvPath, 0o644);
    expect(() => loadOptionalPatientViewResolver(dir)).toThrow('CDS patient-view config requires private file permissions');

    fs.chmodSync(pvPath, 0o600);
    const patientViewResolver = loadOptionalPatientViewResolver(dir);
    expect(patientViewResolver).toBeTypeOf('function');

    const dist = makeTempDir();
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Synthetic</title>');
    const app = createPilotApp({
      origin: ORIGIN,
      registration: REGISTRATION,
      dist,
      cdsResolver: async () => [],
      patientViewResolver,
    });

    const discovery = await request(app).get('/cds-services').set('Host', HOST).expect(200);
    expect(discovery.body.services.map((s) => s.id)).toContain('telesphoros-pgx-patient-view');

    const pvRes = await request(app)
      .post('/cds-services/telesphoros-pgx-patient-view')
      .set('Host', HOST)
      .send({
        hook: 'patient-view',
        hookInstance: '44444444-4444-4444-8444-444444444444',
        context: { userId: 'Practitioner/syn-doc-1', patientId: 'syn-untested-1' },
        prefetch: {
          patient: { resourceType: 'Patient', id: 'syn-untested-1' },
          conditions: {
            resourceType: 'Bundle',
            entry: [
              {
                resource: {
                  resourceType: 'Condition',
                  clinicalStatus: { coding: [{ code: 'active' }] },
                  subject: { reference: 'Patient/syn-untested-1' },
                  code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'I21.9' }] },
                },
              },
            ],
          },
          medications: {
            resourceType: 'Bundle',
            entry: [
              {
                resource: {
                  resourceType: 'MedicationRequest',
                  status: 'active',
                  subject: { reference: 'Patient/syn-untested-1' },
                  medicationCodeableConcept: {
                    coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '32968' }],
                  },
                },
              },
            ],
          },
        },
      })
      .expect(200);
    expect(pvRes.body.cards).toHaveLength(1);
    expect(pvRes.body.cards[0].suggestions[0].actions[0].resource.resourceType).toBe('ServiceRequest');
  });
});
