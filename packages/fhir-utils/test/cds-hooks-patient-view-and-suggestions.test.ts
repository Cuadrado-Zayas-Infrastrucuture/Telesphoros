import { describe, expect, it } from 'vitest';
import {
  buildCdsHooksOrderSelectResponse,
  buildCdsHooksPatientViewResponse,
  CDS_HOOKS_PATIENT_VIEW_SERVICE,
  parseCdsHooksOrderSelectRequest,
  parseCdsHooksPatientViewRequest,
  type CdsPgxGuidanceInput,
  type CdsPreTestLcdRule,
} from '../src/index';

const SYNTHETIC_CLOPIDOGREL_ORDER_SELECT = {
  hook: 'order-select',
  hookInstance: 'syn-hook-fda-2026-001',
  context: {
    userId: 'Practitioner/SYN-DOC-001',
    patientId: 'SYN-PAT-001',
    selections: ['MedicationRequest/SYN-DRAFT-CLOP-001'],
    draftOrders: {
      resourceType: 'Bundle',
      entry: [
        {
          resource: {
            resourceType: 'MedicationRequest',
            id: 'SYN-DRAFT-CLOP-001',
            status: 'draft',
            intent: 'order',
            subject: { reference: 'Patient/SYN-PAT-001' },
            medicationCodeableConcept: {
              coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '32968', display: 'clopidogrel' }],
            },
          },
        },
      ],
    },
  },
  prefetch: {
    patient: { resourceType: 'Patient', id: 'SYN-PAT-001', birthDate: '1970-05-10' },
    conditions: {
      resourceType: 'Bundle',
      entry: [
        {
          resource: {
            resourceType: 'Condition',
            id: 'SYN-COND-ACS',
            clinicalStatus: { coding: [{ code: 'active' }] },
            subject: { reference: 'Patient/SYN-PAT-001' },
            code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'I21.9' }] },
          },
        },
      ],
    },
  },
};

const MOLDX_CARDIO_RULE: CdsPreTestLcdRule = {
  ruleId: 'moldx-cardio-clopidogrel-cyp2c19',
  lcdPolicyId: 'cms-moldx-pgx-2026-v1',
  clinicalDomain: 'cardiology-antiplatelet',
  requiredGenes: ['CYP2C19'],
  triggerMedicationRxcuis: ['32968'],
  qualifyingIcd10Prefixes: ['I20.0', 'I21.', 'I22.', 'Z95.5'],
  cptCodes: ['81225'],
  panelCode: 'TF-OA158-ACUTE-PGX',
  panelDisplay: 'Synthetic Acute PGx Panel (CYP2C19)',
  tatTier: 'expedited-48h',
  attestationTemplate: 'Active diagnosis {icd10} with active RxCUI {rxcui} requires {genes} genotyping per MolDX LCD.',
};

describe('FDA 2026 Non-Device CDS hardening: order-select multi-option suggestions & Criterion 4 basis', () => {
  it('emits non-directive multi-option replacement suggestions, overrideReasons, and Criterion 4 review basis on shown cards', () => {
    const parsed = parseCdsHooksOrderSelectRequest(SYNTHETIC_CLOPIDOGREL_ORDER_SELECT, { asOfDate: '2026-12-07' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const guidance: CdsPgxGuidanceInput[] = [
      {
        rxcui: '32968',
        drug: 'clopidogrel',
        genes: ['CYP2C19'],
        outcome: 'shown',
        strength: 'Strong',
        recommendationText: 'Avoid clopidogrel if possible; consider prasugrel or ticagrelor if no contraindication.',
        implication: 'Reduced active metabolite formation.',
        reasonCode: null,
        citation: {
          guidelineId: 'cpic-clopidogrel-cyp2c19',
          guidelineVersion: '2022.1',
          sourceUrl: 'https://cpicpgx.org/guidelines/guideline-for-clopidogrel-and-cyp2c19/',
          locator: { table: 'Table 2', row: 'Poor Metabolizer', column: 'ACS/PCI' },
        },
        reviewBasis: {
          diplotype: 'CYP2C19 *2/*2',
          phenotype: 'Poor Metabolizer',
          assayMethod: 'TaqMan OpenArray 158 v2.1',
          referenceCertainty: 'confirmed-variant',
          ontologyHash: '4a8f9b2c1d7e6f5a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a',
          manifestSha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
          clinicalExclusions: 'Does not evaluate bleeding risk or prior stroke/TIA.',
        },
        alternatives: [
          {
            rxcui: '855812',
            display: 'prasugrel 10 MG Oral Tablet',
            dosageText: '10 mg PO once daily',
            clinicalNote: 'verify no stroke/TIA history',
          },
          {
            rxcui: '1116635',
            display: 'ticagrelor 90 MG Oral Tablet',
            dosageText: '90 mg PO twice daily',
            clinicalNote: 'verify aspirin <= 100 mg/day',
          },
        ],
        overrideReasons: [
          {
            code: 'contraindication-to-alternatives',
            system: 'https://telesphoros.app/cds/override-reasons',
            display: 'Clinical contraindication to prasugrel and ticagrelor',
          },
        ],
      },
    ];

    const res = buildCdsHooksOrderSelectResponse(parsed.value, guidance, {
      smartAppUrl: 'https://telesphoros.example/smart/evidence',
    });

    expect(res.cards).toHaveLength(1);
    const card = res.cards[0]!;
    expect(card.indicator).toBe('warning');
    expect(card.selectionBehavior).toBe('at-most-one');
    expect(card.suggestions).toHaveLength(2);
    expect(card.suggestions?.[0]?.isRecommended).toBe(false);
    expect(card.suggestions?.[1]?.isRecommended).toBe(false);
    expect(card.suggestions?.[0]?.actions).toEqual([
      {
        type: 'delete',
        description: 'Remove draft clopidogrel order',
        resourceId: 'MedicationRequest/SYN-DRAFT-CLOP-001',
      },
      expect.objectContaining({
        type: 'create',
        resource: expect.objectContaining({
          resourceType: 'MedicationRequest',
          status: 'draft',
          subject: { reference: 'Patient/SYN-PAT-001' },
        }),
      }),
    ]);
    expect(card.overrideReasons).toHaveLength(1);
    expect(card.detail).toContain('Clinical basis: diplotype CYP2C19 *2/*2 / phenotype Poor Metabolizer.');
    expect(card.detail).toContain('Assay coverage: TaqMan OpenArray 158 v2.1 (certainty: confirmed-variant).');
    expect(card.detail).toContain('Provenance: Ontology:4a8f9b2c1d7e | ACM:9f86d081884c.');
    expect(card.detail).toContain('Limitations: Does not evaluate bleeding risk or prior stroke/TIA.');
  });

  it('never emits replacement suggestions or overrideReasons on held outcomes (fail-closed)', () => {
    const parsed = parseCdsHooksOrderSelectRequest(SYNTHETIC_CLOPIDOGREL_ORDER_SELECT, { asOfDate: '2026-12-07' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const heldGuidance: CdsPgxGuidanceInput[] = [
      {
        rxcui: '32968',
        drug: 'clopidogrel',
        genes: ['CYP2C19'],
        outcome: 'held',
        strength: null,
        recommendationText: null,
        implication: null,
        reasonCode: 'cell-disputed',
        citation: null,
        alternatives: [{ rxcui: '855812', display: 'prasugrel 10 MG Oral Tablet' }],
      },
    ];

    const res = buildCdsHooksOrderSelectResponse(parsed.value, heldGuidance);
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0]?.suggestions).toBeUndefined();
    expect(res.cards[0]?.selectionBehavior).toBeUndefined();
    expect(res.cards[0]?.overrideReasons).toBeUndefined();
  });
});

describe('CDS Hooks 2.0 patient-view & Pre-Test Medical Necessity LCD Gatekeeper', () => {
  it('publishes valid CDS_HOOKS_PATIENT_VIEW_SERVICE discovery metadata', () => {
    expect(CDS_HOOKS_PATIENT_VIEW_SERVICE.hook).toBe('patient-view');
    expect(CDS_HOOKS_PATIENT_VIEW_SERVICE.id).toBe('telesphoros-pgx-patient-view');
    expect(CDS_HOOKS_PATIENT_VIEW_SERVICE.prefetch.conditions).toContain('clinical-status=active');
  });

  it('rejects cross-patient prefetch contamination with patient-mismatch', () => {
    const badRequest = {
      hook: 'patient-view',
      hookInstance: 'syn-pv-001',
      context: { userId: 'Practitioner/SYN-DOC-001', patientId: 'SYN-PAT-001' },
      prefetch: {
        conditions: {
          resourceType: 'Bundle',
          entry: [
            {
              resource: {
                resourceType: 'Condition',
                subject: { reference: 'Patient/SYN-PAT-OTHER' },
                code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'I21.9' }] },
              },
            },
          ],
        },
      },
    };
    const parsed = parseCdsHooksPatientViewRequest(badRequest);
    expect(parsed).toEqual({ ok: false, reason: 'patient-mismatch' });
  });

  it('emits an info card with 1-click ServiceRequest suggestion when ICD-10 + active RxCUI match LCD and gene is untested', () => {
    const req = {
      hook: 'patient-view',
      hookInstance: 'syn-pv-002',
      context: { userId: 'Practitioner/SYN-DOC-001', patientId: 'SYN-PAT-001' },
      prefetch: {
        patient: { resourceType: 'Patient', id: 'SYN-PAT-001' },
        conditions: {
          resourceType: 'Bundle',
          entry: [
            {
              resource: {
                resourceType: 'Condition',
                clinicalStatus: { coding: [{ code: 'active' }] },
                subject: { reference: 'Patient/SYN-PAT-001' },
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
                subject: { reference: 'Patient/SYN-PAT-001' },
                medicationCodeableConcept: {
                  coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '32968', display: 'clopidogrel' }],
                },
              },
            },
          ],
        },
      },
    };

    const parsed = parseCdsHooksPatientViewRequest(req);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const res = buildCdsHooksPatientViewResponse(parsed.value, [MOLDX_CARDIO_RULE], {
      existingTestedGenes: ['CYP2D6'],
      smartAppUrl: 'https://telesphoros.example/smart/lcd',
    });

    expect(res.cards).toHaveLength(1);
    const card = res.cards[0]!;
    expect(card.indicator).toBe('info');
    expect(card.selectionBehavior).toBe('at-most-one');
    expect(card.detail).toContain('CPT: 81225');
    expect(card.detail).toContain('I21.9');
    expect(card.suggestions?.[0]?.actions[0]?.type).toBe('create');
    expect(card.suggestions?.[0]?.actions[0]?.resource).toEqual(
      expect.objectContaining({
        resourceType: 'ServiceRequest',
        status: 'draft',
        priority: 'urgent',
        subject: { reference: 'Patient/SYN-PAT-001' },
      }),
    );

    // Suppresses card when CYP2C19 is already tested (prevents duplicate billing)
    const alreadyTested = buildCdsHooksPatientViewResponse(parsed.value, [MOLDX_CARDIO_RULE], {
      existingTestedGenes: ['CYP2C19'],
    });
    expect(alreadyTested.cards).toHaveLength(0);
  });

  it('stays silent when patient lacks a qualifying ICD-10 diagnosis', () => {
    const req = {
      hook: 'patient-view',
      hookInstance: 'syn-pv-003',
      context: { userId: 'Practitioner/SYN-DOC-001', patientId: 'SYN-PAT-001' },
      prefetch: {
        conditions: {
          resourceType: 'Bundle',
          entry: [
            {
              resource: {
                resourceType: 'Condition',
                clinicalStatus: { coding: [{ code: 'active' }] },
                subject: { reference: 'Patient/SYN-PAT-001' },
                code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: 'J06.9' }] },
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
                subject: { reference: 'Patient/SYN-PAT-001' },
                medicationCodeableConcept: {
                  coding: [{ system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '32968' }],
                },
              },
            },
          ],
        },
      },
    };
    const parsed = parseCdsHooksPatientViewRequest(req);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const res = buildCdsHooksPatientViewResponse(parsed.value, [MOLDX_CARDIO_RULE]);
    expect(res.cards).toHaveLength(0);
  });
});
