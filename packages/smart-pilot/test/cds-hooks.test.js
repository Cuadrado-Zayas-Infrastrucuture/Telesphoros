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

  it('exposes opt-in patient-view LCD gatekeeper only when resolvePatientView is configured and enforces patient alignment', async () => {
    // Without resolvePatientView -> 404 (not advertised, fails closed)
    const defaultApp = makeApp();
    await request(defaultApp)
      .post('/cds-services/telesphoros-pgx-patient-view')
      .set('Host', HOST)
      .send({ hook: 'patient-view', hookInstance: '33333333-3333-4333-8333-333333333333', context: { userId: 'Practitioner/syn-doc-1', patientId: 'syn-patient-1' } })
      .expect(404, { error: 'unknown_cds_service' });

    const SYNTHETIC_LCD_RULE = {
      ruleId: 'syn-lcd-cyp2c19-1',
      lcdPolicyId: 'SYN-L39063',
      clinicalDomain: 'Cardiology',
      requiredGenes: ['CYP2C19'],
      triggerMedicationRxcuis: ['syn-rxcui-clopidogrel'],
      qualifyingIcd10Prefixes: ['I21'],
      cptCodes: ['81225'],
      panelCode: 'SYN-PGX-CARDIO',
      panelDisplay: 'Synthetic CYP2C19 PGx Panel',
      tatTier: 'expedited-48h',
      attestationTemplate: 'Synthetic LCD attestation: {icd10} + {rxcui} requires {genes}.',
    };

    const makePatientViewBody = ({ patientId = 'syn-patient-1', condSubject = `Patient/${patientId}` } = {}) => ({
      hook: 'patient-view',
      hookInstance: '44444444-4444-4444-8444-444444444444',
  it('exposes optional patient-view pre-test LCD gatekeeper endpoint with fail-closed controls', async () => {
    // Without resolvePatientView, patient-view stays 404
    const baseApp = makeApp();
    await request(baseApp).post('/cds-services/telesphoros-pgx-patient-view').set('Host', HOST).send({}).expect(404, { error: 'unknown_cds_service' });

    const lcdRule = {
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
    };

    const pvApp = express();
    pvApp.disable('x-powered-by');
    pvApp.use(
      createCdsHooksRouter({
        origin: ORIGIN,
        now: FIXED_NOW,
        resolveGuidance: async () => SYNTHETIC_GUIDANCE,
        resolvePatientView: async (parsed) => ({
          lcdRules: [lcdRule],
          existingTestedGenes: parsed.patientId === 'syn-tested-1' ? ['CYP2C19'] : [],
        }),
      }),
    );

    const disc = await request(pvApp).get('/cds-services').set('Host', HOST).expect(200);
    expect(disc.body.services.map((s) => s.id)).toContain('telesphoros-pgx-patient-view');

    const pvBody = (patientId = 'syn-untested-1', condSubject = `Patient/${patientId}`) => ({
      hook: 'patient-view',
      hookInstance: '33333333-3333-4333-8333-333333333333',
      context: { userId: 'Practitioner/syn-doc-1', patientId },
      prefetch: {
        patient: { resourceType: 'Patient', id: patientId },
        conditions: {
          resourceType: 'Bundle',
          entry: [
            {
              resource: {
                resourceType: 'Condition',
                id: 'cond-mi-1',
                clinicalStatus: { coding: [{ code: 'active' }] },
                subject: { reference: condSubject },
                code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'I21.09' }] },
                clinicalStatus: { coding: [{ code: 'active' }] },
                subject: { reference: condSubject },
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
                id: 'med-clop-1',
                status: 'active',
                subject: { reference: `Patient/${patientId}` },
                medicationCodeableConcept: {
                  coding: [{ system: 'https://telesphoros.app/synthetic-rxcui', code: 'syn-rxcui-clopidogrel' }],
                },
              },
            },
          ],
        },
      },
    });

    const app = express();
    app.disable('x-powered-by');
    let testedGenes = [];
    app.use(
      createCdsHooksRouter({
        origin: ORIGIN,
        now: FIXED_NOW,
        resolveGuidance: async () => SYNTHETIC_GUIDANCE,
        resolvePatientView: async () => ({ lcdRules: [SYNTHETIC_LCD_RULE], existingTestedGenes: testedGenes }),
      }),
    );

    // Discovery now advertises all three hooks
    const disc = await request(app).get('/cds-services').set('Host', HOST).expect(200);
    expect(disc.body.services.map((s) => s.id)).toEqual(['telesphoros-pgx-order-select', 'telesphoros-pgx-order-sign', 'telesphoros-pgx-patient-view']);

    // Untested patient on qualifying ICD-10 + active RxCUI -> info card with ServiceRequest suggestion & SMART link
    const nudge = await request(app).post('/cds-services/telesphoros-pgx-patient-view').set('Host', HOST).send(makePatientViewBody()).expect(200);
    expect(nudge.body.cards).toHaveLength(1);
    expect(nudge.body.cards[0].indicator).toBe('info');
    expect(nudge.body.cards[0].suggestions).toHaveLength(1);
    expect(nudge.body.cards[0].links).toEqual([{ label: 'Review PGx pre-test LCD criteria in Telesphoros', url: `${ORIGIN}/smart/evidence`, type: 'smart' }]);

    // Already-tested patient -> silent ({ cards: [] })
    testedGenes = ['CYP2C19'];
    const silent = await request(app).post('/cds-services/telesphoros-pgx-patient-view').set('Host', HOST).send(makePatientViewBody()).expect(200);
    expect(silent.body).toEqual({ cards: [] });

    // Cross-patient Condition in prefetch -> 422 patient_mismatch
    await request(app)
      .post('/cds-services/telesphoros-pgx-patient-view')
      .set('Host', HOST)
      .send(makePatientViewBody({ patientId: 'syn-patient-1', condSubject: 'Patient/syn-patient-OTHER' }))
                status: 'active',
                subject: { reference: `Patient/${patientId}` },
                medicationCodeableConcept: {
                  coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '32968' }],
                },
              },
            },
          ],
        },
      },
    });

    const eligible = await request(pvApp).post('/cds-services/telesphoros-pgx-patient-view').set('Host', HOST).send(pvBody('syn-untested-1')).expect(200);
    expect(eligible.body.cards).toHaveLength(1);
    expect(eligible.body.cards[0].indicator).toBe('info');
    expect(eligible.body.cards[0].suggestions[0].actions[0].resource.resourceType).toBe('ServiceRequest');

    // Already tested -> silent
    const tested = await request(pvApp).post('/cds-services/telesphoros-pgx-patient-view').set('Host', HOST).send(pvBody('syn-tested-1')).expect(200);
    expect(tested.body).toEqual({ cards: [] });

    // Cross-patient prefetch -> 422
    await request(pvApp)
      .post('/cds-services/telesphoros-pgx-patient-view')
      .set('Host', HOST)
      .send(pvBody('syn-untested-1', 'Patient/syn-OTHER'))
      .expect(422, { error: 'patient_mismatch' });
  });
});
