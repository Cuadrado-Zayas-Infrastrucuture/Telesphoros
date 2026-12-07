import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCdsHooksRouter } from '../src/cds-hooks-router.js';
import { createStoredCdsGuidanceResolver } from '../src/cds-stored-resolver.js';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const PATIENT_ID = '22222222-2222-4222-8222-222222222222';
const REPORT_ID = '33333333-3333-4333-8333-333333333333';
const EVALUATION_ID = '44444444-4444-4444-8444-444444444444';
const ISSUER = 'http://127.0.0.1:8799/issuer';
const CLIENT_ID = 'syn-smart-pilot';
const ORIGIN = 'http://127.0.0.1:8767';
const HOST = '127.0.0.1:8767';
const FIXED_NOW = () => Date.parse('2026-12-07T00:00:00.000Z');

function makeAccessToken(expOffsetSec = 3600) {
  return jwt.sign(
    {
      sub: 'syn-clinician-1',
      iss: ISSUER,
      client_id: CLIENT_ID,
      token_use: 'access',
      exp: Math.floor(FIXED_NOW() / 1000) + expOffsetSec,
      'cognito:groups': [`tenant:${TENANT_ID}`],
    },
    'synthetic-test-secret',
  );
}

function makeEvaluationDto(overrides = {}) {
  return {
    id: EVALUATION_ID,
    reportId: REPORT_ID,
    patientId: PATIENT_ID,
    captureId: null,
    acceptance: null,
    disposition: 'evaluated',
    holdCode: null,
    hold: null,
    knowledgeSetId: 'k'.repeat(64),
    engineVersion: 'syn-engine-1',
    scope: 'synthetic-structured-assessment',
    clinicalUse: 'not-approved',
    state: 'active',
    supersededBy: null,
    results: [],
    geneStates: [
      {
        gene: 'CYP2C19',
        state: 'canonical',
        phenotype: 'Intermediate Metabolizer',
        diplotype: '*1/*2',
        activityScore: null,
        reasonCode: null,
      },
    ],
    geneInputs: [{ gene: 'CYP2C19', state: 'diplotype', diplotype: '*1/*2' }],
    corrections: [],
    current: true,
    advisory: {
      activeDisputes: 0,
      patientLink: 'verified',
      knowledge: { evaluatedWith: 'k'.repeat(64), loadedNow: 'k'.repeat(64), status: 'same' },
    },
    actionable: false,
    createdAt: '2026-12-07T00:00:00.000Z',
    ...overrides,
  };
}

const ZONE_K_CLOPIDOGREL_LOOKUP = {
  source: 'zone-k-postgres',
  knowledgeSetId: 'k'.repeat(64),
  query: { rxcui: 'syn-rxcui-clopidogrel' },
  therapeuticClasses: [],
  genes: [],
  modifiers: [],
  guidelines: [
    {
      id: 'clopidogrel-cyp2c19-pci',
      title: 'Synthetic PCI guideline',
      drug: 'clopidogrel',
      rxcui: 'syn-rxcui-clopidogrel',
      guidelineVersion: 'synthetic-ontology-1',
      cpicLevel: 'A',
      context: { indication: { system: 'snomed', code: '415070008', label: 'PCI' }, population: 'adult', route: ['oral'] },
      genes: ['CYP2C19'],
      supersedes: [],
      externalRefs: [{ origin: 'cpic', label: 'Synthetic CPIC PCI', url: 'https://example.invalid/cpic/pci' }],
      verifiedCellCount: 1,
      heldCellCount: 0,
      recommendations: [
        {
          when: { CYP2C19: 'Intermediate Metabolizer' },
          locator: { table: 'Table PCI-1', row: 'Intermediate Metabolizer' },
          verificationState: 'verified',
          verifiedBy: 'SYN-QA',
          verifiedAt: '2026-12-06',
          disputeNote: null,
          strength: 'Strong',
          recommendationText: 'Synthetic Zone K (PCI): avoid clopidogrel and use alternative P2Y12 inhibitor.',
          implication: 'Synthetic implication: reduced bioactivation in PCI.',
          origin: 'unknown',
        },
      ],
    },
    {
      id: 'clopidogrel-cyp2c19-stroke',
      title: 'Synthetic Stroke guideline',
      drug: 'clopidogrel',
      rxcui: 'syn-rxcui-clopidogrel',
      guidelineVersion: 'synthetic-ontology-1',
      cpicLevel: 'A',
      context: { indication: { system: 'icd10', code: 'I63', label: 'Stroke' }, population: 'adult', route: ['oral'] },
      genes: ['CYP2C19'],
      supersedes: [],
      externalRefs: [{ origin: 'cpic', label: 'Synthetic CPIC Stroke', url: 'https://example.invalid/cpic/stroke' }],
      verifiedCellCount: 1,
      heldCellCount: 0,
      recommendations: [
        {
          when: { CYP2C19: 'Intermediate Metabolizer' },
          locator: { table: 'Table Stroke-2', row: 'Intermediate Metabolizer' },
          verificationState: 'verified',
          verifiedBy: 'SYN-QA',
          verifiedAt: '2026-12-06',
          disputeNote: null,
          strength: 'Moderate',
          recommendationText: 'Synthetic Zone K (Stroke): consider alternative neurovascular antiplatelet.',
          implication: null,
          origin: 'unknown',
        },
      ],
    },
  ],
};

const ZONE_K_OMEPRAZOLE_UNVERIFIED = {
  source: 'zone-k-postgres',
  knowledgeSetId: 'k'.repeat(64),
  query: { rxcui: 'syn-rxcui-omeprazole' },
  therapeuticClasses: [],
  genes: [],
  modifiers: [],
  guidelines: [
    {
      id: 'omeprazole-cyp2c19',
      title: 'Synthetic omeprazole guideline',
      drug: 'omeprazole',
      rxcui: 'syn-rxcui-omeprazole',
      guidelineVersion: 'synthetic-ontology-1',
      cpicLevel: 'A',
      context: { population: 'all', route: ['oral'] },
      genes: ['CYP2C19'],
      supersedes: [],
      externalRefs: [],
      verifiedCellCount: 0,
      heldCellCount: 1,
      recommendations: [
        {
          when: { CYP2C19: 'Intermediate Metabolizer' },
          locator: { table: 'Table PPI-1', row: 'Intermediate Metabolizer' },
          verificationState: 'unverified',
          verifiedBy: null,
          verifiedAt: null,
          disputeNote: null,
          strength: 'Optional',
          recommendationText: null,
          implication: null,
          origin: 'unknown',
        },
      ],
    },
  ],
};

function makeOrderSelectBody({ patientId = 'ehr-patient-1', rxcui = 'syn-rxcui-clopidogrel', conditionSystem, conditionCode } = {}) {
  return {
    hook: 'order-select',
    hookInstance: '33333333-3333-4333-8333-333333333333',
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
              subject: { reference: `Patient/${patientId}` },
              medicationCodeableConcept: {
                coding: [{ system: 'https://telesphoros.app/synthetic-rxcui', code: rxcui }],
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

describe('createStoredCdsGuidanceResolver + createCdsHooksRouter end-to-end synthetic flow', () => {
  let apiServer;
  let apiBaseUrl;
  let currentEvaluation = makeEvaluationDto();

  beforeAll(async () => {
    const api = express();
    api.get('/api/v1/me', (_req, res) => res.json({ roles: ['clinician'] }));
    api.get(`/api/v1/evaluations/${EVALUATION_ID}`, (_req, res) => res.json(currentEvaluation));
    api.get('/api/v1/pgx-ontology/lookup', (req, res) => {
      if (req.query.rxcui === 'syn-rxcui-clopidogrel') return res.json(ZONE_K_CLOPIDOGREL_LOOKUP);
      if (req.query.rxcui === 'syn-rxcui-omeprazole') return res.json(ZONE_K_OMEPRAZOLE_UNVERIFIED);
      if (req.query.rxcui === 'syn-rxcui-codeine') {
        return res.json({
          source: 'zone-k-postgres',
          knowledgeSetId: 'k'.repeat(64),
          query: req.query,
          therapeuticClasses: [],
          genes: [],
          modifiers: [],
          guidelines: [
            {
              id: 'codeine-cyp2d6',
              title: 'Synthetic codeine guideline',
              drug: 'codeine',
              rxcui: 'syn-rxcui-codeine',
              guidelineVersion: 'synthetic-ontology-1',
              cpicLevel: 'A',
              context: null,
              genes: ['CYP2D6'],
              supersedes: [],
              externalRefs: [{ origin: 'cpic', label: 'Synthetic CPIC Codeine', url: 'https://example.invalid/cpic/codeine' }],
              verifiedCellCount: 1,
              heldCellCount: 0,
              recommendations: [
                {
                  when: { CYP2D6: 'Normal Metabolizer' },
                  locator: { table: 'Table Codeine-1', row: 'Normal Metabolizer' },
                  verificationState: 'verified',
                  verifiedBy: 'SYN-QA',
                  verifiedAt: '2026-12-06',
                  disputeNote: null,
                  strength: 'Optional',
                  recommendationText: 'Synthetic Zone K: standard codeine dosing for CYP2D6 Normal Metabolizer.',
                  implication: null,
                  origin: 'unknown',
                },
              ],
            },
          ],
        });
      }
      if (req.query.rxcui === '4493') {
        return res.json({
          source: 'zone-k-postgres',
          knowledgeSetId: 'k'.repeat(64),
          query: req.query,
          therapeuticClasses: [],
          genes: [],
          guidelines: [],
          modifiers: [
            {
              listId: 'syn-mod-list',
              ingredient: 'fluoxetine',
              rxcui: '4493',
              gene: 'CYP2D6',
              hgncId: 'syn-hgnc-cyp2d6',
              effect: 'inhibitor',
              strength: 'strong',
              source: 'FDA',
              sourceUrl: 'https://example.invalid/fda-modifiers',
              sourceVersion: '1',
            },
          ],
        });
      }
      return res.json({ source: 'zone-k-postgres', knowledgeSetId: 'k'.repeat(64), query: req.query, therapeuticClasses: [], genes: [], guidelines: [], modifiers: [] });
    });
    apiServer = await new Promise((resolve) => {
      const s = api.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = apiServer.address();
    apiBaseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  });

  afterAll(async () => {
    await new Promise((resolve) => apiServer?.close(resolve));
  });

  function makeRouterApp(token = makeAccessToken()) {
    const resolveGuidance = createStoredCdsGuidanceResolver(
      {
        mode: 'stored-synthetic-cds',
        apiBaseUrl,
        issuer: ISSUER,
        clientId: CLIENT_ID,
        readers: [
          {
            clinician: 'Practitioner/syn-doc-1',
            subject: 'syn-clinician-1',
            tenantId: TENANT_ID,
            token,
          },
        ],
        patientBindings: [
          {
            ehrPatientId: 'ehr-patient-1',
            patientId: PATIENT_ID,
            evaluationId: EVALUATION_ID,
          },
        ],
      },
      FIXED_NOW,
    );
    const app = express();
    app.use(createCdsHooksRouter({ origin: ORIGIN, now: FIXED_NOW, resolveGuidance }));
    return app;
  }

  it('resolves stored EvaluationDto + Zone K rxcui lookup into PCI vs Stroke CDS cards with SMART deep link', async () => {
    currentEvaluation = makeEvaluationDto();
    const app = makeRouterApp();

    const pci = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://snomed.info/sct', conditionCode: '415070008' }))
      .expect(200);
    expect(pci.body.cards).toHaveLength(1);
    expect(pci.body.cards[0].detail).toContain('Synthetic Zone K (PCI): avoid clopidogrel');
    expect(pci.body.cards[0].links).toEqual([{ label: 'Inspect PGx evidence in Telesphoros', url: `${ORIGIN}/smart/evidence`, type: 'smart' }]);

    const stroke = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://hl7.org/fhir/sid/icd-10-cm', conditionCode: 'I63' }))
      .expect(200);
    expect(stroke.body.cards).toHaveLength(1);
    expect(stroke.body.cards[0].detail).toContain('Synthetic Zone K (Stroke): consider alternative neurovascular antiplatelet.');
  });

  it('emits an explicit hold card (never leaking wording) for unverified Zone K cells or disputed/unverified evaluations', async () => {
    currentEvaluation = makeEvaluationDto();
    const app = makeRouterApp();

    // Unverified Zone K cell -> held card with out-of-review-scope
    const unverified = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ rxcui: 'syn-rxcui-omeprazole' }))
      .expect(200);
    expect(unverified.body.cards).toHaveLength(1);
    expect(unverified.body.cards[0].indicator).toBe('warning');
    expect(unverified.body.cards[0].detail).toContain('out-of-review-scope');

    // Disputed evaluation -> held card (even when PCI context and verified Zone K cell exist)
    currentEvaluation = makeEvaluationDto({
      advisory: { activeDisputes: 1, patientLink: 'verified' },
    });
    const disputed = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://snomed.info/sct', conditionCode: '415070008' }))
      .expect(200);
    expect(disputed.body.cards).toHaveLength(1);
    expect(disputed.body.cards[0].detail).toContain('cell-disputed');
    expect(disputed.body.cards[0].detail).not.toContain('avoid clopidogrel');
  });

  it('stays silent for unbound EHR patients and refuses expired tokens with 503', async () => {
    currentEvaluation = makeEvaluationDto();
    const app = makeRouterApp();

    const unbound = await request(app)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ patientId: 'ehr-patient-UNKNOWN' }))
      .expect(200);
    expect(unbound.body).toEqual({ cards: [] });

    const expiredApp = makeRouterApp(makeAccessToken(-10));
    await request(expiredApp)
      .post('/cds-services/telesphoros-pgx-order-select')
      .set('Host', HOST)
      .send(makeOrderSelectBody({ conditionSystem: 'http://snomed.info/sct', conditionCode: '415070008' }))
      .expect(503, { error: 'cds_guidance_unavailable' });
  });

  it('serves POST /cds-services/telesphoros-pgx-order-sign with Zone K phenoconversion notices and refuses cross-patient active medications', async () => {
    currentEvaluation = makeEvaluationDto({
      geneStates: [
        {
          gene: 'CYP2D6',
          state: 'canonical',
          phenotype: 'Normal Metabolizer',
          diplotype: '*1/*1',
          activityScore: '2',
          reasonCode: null,
        },
      ],
    });
    const app = makeRouterApp();

    const orderSignBody = {
      hook: 'order-sign',
      hookInstance: '77777777-7777-4777-8777-777777777777',
      context: {
        userId: 'Practitioner/syn-doc-1',
        patientId: 'ehr-patient-1',
        draftOrders: {
          resourceType: 'Bundle',
          type: 'collection',
          entry: [
            {
              resource: {
                resourceType: 'MedicationRequest',
                id: 'draft-codeine-1',
                status: 'draft',
                intent: 'order',
                subject: { reference: 'Patient/ehr-patient-1' },
                medicationCodeableConcept: {
                  coding: [{ system: 'https://telesphoros.app/synthetic-rxcui', code: 'syn-rxcui-codeine' }],
                },
              },
            },
          ],
        },
      },
      prefetch: {
        patient: { resourceType: 'Patient', id: 'ehr-patient-1', birthDate: '1970-01-01' },
        medications: {
          resourceType: 'Bundle',
          type: 'searchset',
          entry: [
            {
              resource: {
                resourceType: 'MedicationRequest',
                id: 'active-fluoxetine-1',
                status: 'active',
                intent: 'order',
                subject: { reference: 'Patient/ehr-patient-1' },
                medicationCodeableConcept: {
                  coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '4493' }],
                },
              },
            },
          ],
        },
      },
    };

    const res = await request(app).post('/cds-services/telesphoros-pgx-order-sign').set('Host', HOST).send(orderSignBody).expect(200);
    expect(res.body.cards).toHaveLength(1);
    expect(res.body.cards[0].indicator).toBe('warning');
    expect(res.body.cards[0].detail).toContain('Synthetic Zone K: standard codeine dosing for CYP2D6 Normal Metabolizer.');
    expect(res.body.cards[0].detail).toContain('Phenoconversion notice: active medication fluoxetine (RxCUI 4493) is a strong CYP2D6 inhibitor');

    // Cross-patient active medication in prefetch.medications -> 422
    const crossPatientBody = structuredClone(orderSignBody);
    crossPatientBody.prefetch.medications.entry[0].resource.subject.reference = 'Patient/ehr-patient-OTHER';
    await request(app).post('/cds-services/telesphoros-pgx-order-sign').set('Host', HOST).send(crossPatientBody).expect(422, { error: 'patient_mismatch' });
  });
});
