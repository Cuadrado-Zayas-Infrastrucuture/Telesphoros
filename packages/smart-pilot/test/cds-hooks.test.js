import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createCdsHooksRouter } from '../src/cds-hooks-router.js';

const ORIGIN = 'http://127.0.0.1:8767';
const HOST = '127.0.0.1:8767';
const FIXED_NOW = () => Date.parse('2026-12-06T00:00:00.000Z');

const SYNTHETIC_GUIDANCE = [
  {
    rxcui: 'syn-rxcui-clopidogrel',
    drug: 'clopidogrel',
    genes: ['CYP2C19'],
    outcome: 'shown',
    strength: 'Strong',
    recommendationText: 'Synthetic PCI: avoid clopidogrel and use alternative P2Y12 agent.',
    implication: 'Synthetic implication: reduced bioactivation in PCI.',
    reasonCode: null,
    citation: {
      guidelineId: 'clopidogrel-cyp2c19-pci',
      guidelineVersion: 'synthetic-ontology-1',
      sourceUrl: 'https://example.invalid/cpic/clopidogrel-pci',
      locator: { table: 'Table PCI-1', row: 'Intermediate Metabolizer', column: null },
    },
    context: { indication: { system: 'snomed', code: '415070008' }, population: 'adult' },
  },
  {
    rxcui: 'syn-rxcui-clopidogrel',
    drug: 'clopidogrel',
    genes: ['CYP2C19'],
    outcome: 'shown',
    strength: 'Moderate',
    recommendationText: 'Synthetic Stroke: consider non-CYP2C19 neurovascular alternative.',
    implication: null,
    reasonCode: null,
    citation: {
      guidelineId: 'clopidogrel-cyp2c19-stroke',
      guidelineVersion: 'synthetic-ontology-1',
      sourceUrl: 'https://example.invalid/cpic/clopidogrel-stroke',
      locator: { table: 'Table Stroke-2', row: 'Intermediate Metabolizer', column: null },
    },
    context: { indication: { system: 'icd10', code: 'I63' }, population: 'adult' },
  },
];

function makeApp(resolveGuidance = async () => SYNTHETIC_GUIDANCE) {
  const app = express();
  app.disable('x-powered-by');
  app.use(createCdsHooksRouter({ origin: ORIGIN, now: FIXED_NOW, resolveGuidance }));
  return app;
}

function makeOrderSelectBody({
  patientId = 'syn-patient-1',
  orderSubject = `Patient/${patientId}`,
  rxcuiSystem = 'https://telesphoros.app/synthetic-rxcui',
  rxcuiCode = 'syn-rxcui-clopidogrel',
  conditionSystem,
  conditionCode,
} = {}) {
  return {
    hook: 'order-select',
    hookInstance: '22222222-2222-4222-8222-222222222222',
    context: {
      userId: 'Practitioner/syn-doc-1',
      patientId,
      selections: ['MedicationRequest/medreq-1'],
      draftOrders: {
        resourceType: 'Bundle',
        type: 'collection',
        entry: [
          {
            resource: {
              resourceType: 'MedicationRequest',
              id: 'medreq-1',
              status: 'draft',
              intent: 'order',
              subject: { reference: orderSubject },
              medicationCodeableConcept: {
                coding: [{ system: rxcuiSystem, code: rxcuiCode }],
              },
            },
          },
        ],
      },
    },
    prefetch: {
      patient: { resourceType: 'Patient', id: patientId, birthDate: '1970-01-01' },
      ...(conditionCode
        ? {
            conditions: {
              resourceType: 'Bundle',
              type: 'searchset',
              entry: [
                {
                  resource: {
                    resourceType: 'Condition',
                    id: 'cond-1',
                    clinicalStatus: { coding: [{ code: 'active' }] },
                    subject: { reference: `Patient/${patientId}` },
                    code: { coding: [{ system: conditionSystem, code: conditionCode }] },
                  },
                },
              ],
            },
          }
        : {}),
    },
  };
}

describe('synthetic CDS Hooks 2.0 router (isolated smart-pilot)', () => {
  it('refuses NODE_ENV=production and non-loopback origins', () => {
    const prev = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(() => createCdsHooksRouter({ origin: ORIGIN, resolveGuidance: async () => [] })).toThrow('synthetic_only');
    } finally {
      process.env.NODE_ENV = prev;
    }
    expect(() => createCdsHooksRouter({ origin: 'https://example.com', resolveGuidance: async () => [] })).toThrow();
  });

  it('serves CDS Hooks 2.0 discovery on GET /cds-services with security headers', async () => {
    const app = makeApp();
    const res = await request(app).get('/cds-services').set('Host', HOST).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.body.services.map((s) => s.id)).toEqual(['telesphoros-pgx-order-select', 'telesphoros-pgx-order-sign']);
    expect(res.body.services[0]).toMatchObject({
      hook: 'order-select',
      id: 'telesphoros-pgx-order-select',
    });
    expect(res.body.services[1]).toMatchObject({
      hook: 'order-sign',
      id: 'telesphoros-pgx-order-sign',
    });
  });

  it('returns context-disambiguated cards with SMART deep link, hold cards on missing context, and silence on non-PGx drugs', async () => {
    const app = makeApp();

    // PCI (SNOMED 415070008)
    const pci = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://snomed.info/sct', conditionCode: '415070008' }))
      .expect(200);
    expect(pci.body.cards).toHaveLength(1);
    expect(pci.body.cards[0].detail).toContain('Synthetic PCI: avoid clopidogrel');
    expect(pci.body.cards[0].links).toEqual([{ label: 'Inspect PGx evidence in Telesphoros', url: `${ORIGIN}/smart/evidence`, type: 'smart' }]);

    // Stroke (ICD-10 I63)
    const stroke = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://hl7.org/fhir/sid/icd-10-cm', conditionCode: 'I63' }))
      .expect(200);
    expect(stroke.body.cards).toHaveLength(1);
    expect(stroke.body.cards[0].detail).toContain('Synthetic Stroke: consider non-CYP2C19');

    // Missing context -> fail-closed hold card with zero leaked wording
    const missingCtx = await request(app).post('/cds-services/telesphoros-pgx-order-select').set('Host', HOST).send(makeOrderSelectBody()).expect(200);
    expect(missingCtx.body.cards).toHaveLength(1);
    expect(missingCtx.body.cards[0].detail).toContain('knowledge-gap');
    expect(missingCtx.body.cards[0].detail).not.toContain('Synthetic PCI');
    expect(missingCtx.body.cards[0].detail).not.toContain('Synthetic Stroke');

    // Non-PGx drug -> completely silent
    const silent = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ rxcuiSystem: 'http://www.nlm.nih.gov/research/umls/rxnorm', rxcuiCode: '161' }))
      .expect(200);
    expect(silent.body).toEqual({ cards: [] });
  });

  it('enforces host, method, hook-id, cross-patient, payload-size, and upstream-failure refusal controls', async () => {
    const app = makeApp();

    await request(app).get('/cds-services').set('Host', 'evil.invalid:8767').expect(400, { error: 'invalid_host' });
    await request(app).delete('/cds-services').set('Host', HOST).expect(405, { error: 'method_not_allowed' });
    await request(app).get('/cds-services/telesphoros-pgx-order-select').set('Host', HOST).expect(405, { error: 'method_not_allowed' });
    await request(app).post('/cds-services/unknown-hook').set('Host', HOST).send({}).expect(404, { error: 'unknown_cds_service' });

    await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ patientId: 'syn-patient-1', orderSubject: 'Patient/syn-patient-OTHER' }))
      .expect(422, { error: 'patient_mismatch' });

    await request(app).post('/cds-services/telesphoros-pgx-order-select').set('Host', HOST).send({ hook: 'patient-view' }).expect(400, { error: 'invalid_cds_request' });

    // Oversized body (> 128 KiB)
    await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ pad: 'a'.repeat(150 * 1024) }))
      .expect(413, { error: 'payload_too_large' });

    // Upstream guidance failure -> 503 without leaking error text
    const failingApp = makeApp(async () => {
      throw new Error('SECRET_INTERNAL_STACK');
    });
    const failed = await request(failingApp)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://snomed.info/sct', conditionCode: '415070008' }))
      .expect(503, { error: 'cds_guidance_unavailable' });
    expect(JSON.stringify(failed.body)).not.toContain('SECRET_INTERNAL_STACK');
  });
});
