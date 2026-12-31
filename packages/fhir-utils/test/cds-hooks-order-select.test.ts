import { describe, expect, it } from 'vitest';
import { buildCdsHooksOrderSelectResponse, CDS_HOOKS_ORDER_SELECT_SERVICE, parseCdsHooksOrderSelectRequest, type CdsPgxGuidanceInput } from '../src/index';

const RXNORM_SYSTEM = 'http://www.nlm.nih.gov/research/umls/rxnorm';
const SYNTHETIC_RXCUI_SYSTEM = 'https://telesphoros.app/synthetic-rxcui';
const SNOMED_SYSTEM = 'http://snomed.info/sct';
const ICD10_SYSTEM = 'http://hl7.org/fhir/sid/icd-10-cm';

function makeOrderSelectRequest(
  overrides: {
    patientId?: string;
    orderSubject?: string;
    rxcuiSystem?: string;
    rxcuiCode?: string;
    conditionSystem?: string;
    conditionCode?: string;
    conditionStatus?: string;
    conditionSubject?: string;
    birthDate?: string;
  } = {},
) {
  const patientId = overrides.patientId ?? 'syn-patient-1';
  const orderId = 'medreq-1';
  return {
    hook: 'order-select',
    hookInstance: '11111111-1111-4111-8111-111111111111',
    context: {
      userId: 'Practitioner/syn-doc-1',
      patientId,
      selections: [`MedicationRequest/${orderId}`],
      draftOrders: {
        resourceType: 'Bundle',
        type: 'collection',
        entry: [
          {
            resource: {
              resourceType: 'MedicationRequest',
              id: orderId,
              status: 'draft',
              intent: 'order',
              subject: { reference: overrides.orderSubject ?? `Patient/${patientId}` },
              medicationCodeableConcept: {
                text: 'Clopidogrel 75 mg oral tablet',
                coding: overrides.rxcuiCode
                  ? [{ system: overrides.rxcuiSystem ?? SYNTHETIC_RXCUI_SYSTEM, code: overrides.rxcuiCode, display: 'clopidogrel' }]
                  : [{ system: 'http://example.invalid/local-drug', code: 'LOCAL-1', display: 'clopidogrel' }],
              },
            },
          },
        ],
      },
    },
    prefetch: {
      ...(overrides.birthDate ? { patient: { resourceType: 'Patient', id: patientId, birthDate: overrides.birthDate } } : {}),
      ...(overrides.conditionCode
        ? {
            conditions: {
              resourceType: 'Bundle',
              type: 'searchset',
              entry: [
                {
                  resource: {
                    resourceType: 'Condition',
                    id: 'cond-1',
                    clinicalStatus: {
                      coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: overrides.conditionStatus ?? 'active' }],
                    },
                    subject: { reference: overrides.conditionSubject ?? `Patient/${patientId}` },
                    code: {
                      coding: [{ system: overrides.conditionSystem ?? SNOMED_SYSTEM, code: overrides.conditionCode }],
                    },
                  },
                },
              ],
            },
          }
        : {}),
    },
  };
}

const CLOPIDOGREL_GUIDANCE: CdsPgxGuidanceInput[] = [
  {
    rxcui: 'syn-rxcui-clopidogrel',
    drug: 'clopidogrel',
    genes: ['CYP2C19'],
    outcome: 'shown',
    strength: 'Strong',
    recommendationText: 'Synthetic ontology (PCI/ACS): avoid standard clopidogrel and select an alternative non-CYP2C19 P2Y12 agent.',
    implication: 'Synthetic implication: reduced active metabolite in ACS/PCI.',
    reasonCode: null,
    citation: {
      guidelineId: 'clopidogrel-cyp2c19-pci',
      guidelineVersion: 'synthetic-ontology-1',
      sourceUrl: 'https://example.invalid/cpic/clopidogrel-pci',
      locator: { table: 'Synthetic Table PCI-1', row: 'Intermediate Metabolizer', column: null },
    },
    context: { indication: { system: 'snomed', code: '415070008' }, population: 'adult' },
  },
  {
    rxcui: 'syn-rxcui-clopidogrel',
    drug: 'clopidogrel',
    genes: ['CYP2C19'],
    outcome: 'shown',
    strength: 'Moderate',
    recommendationText: 'Synthetic ontology (Stroke/TIA): consider non-CYP2C19 neurovascular antiplatelet alternative.',
    implication: 'Synthetic implication: reduced bioactivation in secondary stroke prevention.',
    reasonCode: null,
    citation: {
      guidelineId: 'clopidogrel-cyp2c19-stroke',
      guidelineVersion: 'synthetic-ontology-1',
      sourceUrl: 'https://example.invalid/cpic/clopidogrel-stroke',
      locator: { table: 'Synthetic Table Stroke-2', row: 'Intermediate Metabolizer', column: null },
    },
    context: { indication: { system: 'icd10', code: 'I63' }, population: 'adult' },
  },
];

describe('CDS Hooks 2.0 order-select deterministic PGx adapter', () => {
  it('publishes a valid discovery descriptor with prefetch templates', () => {
    expect(CDS_HOOKS_ORDER_SELECT_SERVICE).toMatchObject({
      hook: 'order-select',
      id: 'telesphoros-pgx-order-select',
      prefetch: {
        patient: 'Patient/{{context.patientId}}',
        conditions: 'Condition?patient={{context.patientId}}&clinical-status=active',
      },
    });
  });

  it('disambiguates PCI (SNOMED 415070008) vs Stroke (ICD-10 I63) deterministically and attaches SMART deep link', () => {
    const pciParsed = parseCdsHooksOrderSelectRequest(
      makeOrderSelectRequest({
        rxcuiCode: 'syn-rxcui-clopidogrel',
        conditionSystem: SNOMED_SYSTEM,
        conditionCode: '415070008',
        birthDate: '1970-05-01',
      }),
      { asOfDate: '2026-12-06' },
    );
    expect(pciParsed.ok).toBe(true);
    if (!pciParsed.ok) return;
    expect(pciParsed.value.population).toBe('adult');

    const pciResponse = buildCdsHooksOrderSelectResponse(pciParsed.value, CLOPIDOGREL_GUIDANCE, {
      smartAppUrl: 'http://127.0.0.1:4100/auth/fhir/pilot/viewer',
    });
    expect(pciResponse.cards).toHaveLength(1);
    expect(pciResponse.cards[0]).toMatchObject({
      indicator: 'warning',
      source: {
        label: 'Telesphoros PGx CDS (Synthetic — Not for Clinical Use)',
        url: 'https://example.invalid/cpic/clopidogrel-pci',
      },
      links: [{ label: 'Inspect PGx evidence in Telesphoros', url: 'http://127.0.0.1:4100/auth/fhir/pilot/viewer', type: 'smart' }],
    });
    expect(pciResponse.cards[0]!.detail).toContain('Synthetic ontology (PCI/ACS): avoid standard clopidogrel');
    expect(pciResponse.cards[0]!.detail).toContain('This does not mean it is safe.');

    // Deterministic UUID across repeated identical calls
    const pciRepeat = buildCdsHooksOrderSelectResponse(pciParsed.value, CLOPIDOGREL_GUIDANCE, {
      smartAppUrl: 'http://127.0.0.1:4100/auth/fhir/pilot/viewer',
    });
    expect(pciRepeat.cards[0]!.uuid).toBe(pciResponse.cards[0]!.uuid);

    // Stroke context selects the ICD-10 I63 guideline instead
    const strokeParsed = parseCdsHooksOrderSelectRequest(
      makeOrderSelectRequest({
        rxcuiCode: 'syn-rxcui-clopidogrel',
        conditionSystem: ICD10_SYSTEM,
        conditionCode: 'I63',
        birthDate: '1970-05-01',
      }),
      { asOfDate: '2026-12-06' },
    );
    expect(strokeParsed.ok).toBe(true);
    if (!strokeParsed.ok) return;
    const strokeResponse = buildCdsHooksOrderSelectResponse(strokeParsed.value, CLOPIDOGREL_GUIDANCE);
    expect(strokeResponse.cards).toHaveLength(1);
    expect(strokeResponse.cards[0]!.detail).toContain('Synthetic ontology (Stroke/TIA): consider non-CYP2C19 neurovascular antiplatelet alternative.');
  });

  it('fails closed with a hold card (no leaked wording) when required clinical context is missing or inactive', () => {
    const missingCtx = parseCdsHooksOrderSelectRequest(
      makeOrderSelectRequest({
        rxcuiCode: 'syn-rxcui-clopidogrel',
        conditionSystem: SNOMED_SYSTEM,
        conditionCode: '415070008',
        conditionStatus: 'resolved',
      }),
    );
    expect(missingCtx.ok).toBe(true);
    if (!missingCtx.ok) return;
    expect(missingCtx.value.indications).toEqual([]);

    const res = buildCdsHooksOrderSelectResponse(missingCtx.value, CLOPIDOGREL_GUIDANCE);
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0]!.indicator).toBe('warning');
    expect(res.cards[0]!.detail).toContain('clinical-context-required');
    expect(res.cards[0]!.detail).not.toContain('PCI/ACS');
    expect(res.cards[0]!.detail).not.toContain('Stroke/TIA');
  });

  it('never leaks recommendationText or implication on held/disputed results', () => {
    const parsed = parseCdsHooksOrderSelectRequest(makeOrderSelectRequest({ rxcuiSystem: RXNORM_SYSTEM, rxcuiCode: '7646' }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const heldGuidance: CdsPgxGuidanceInput[] = [
      {
        rxcui: '7646',
        drug: 'omeprazole',
        genes: ['CYP2C19'],
        outcome: 'held',
        strength: null,
        recommendationText: 'SECRET_UNVERIFIED_TEXT_MUST_NOT_LEAK',
        implication: 'SECRET_IMPLICATION_MUST_NOT_LEAK',
        reasonCode: 'cell-disputed',
        citation: {
          guidelineId: 'omeprazole-cyp2c19',
          guidelineVersion: 'synthetic-ontology-1',
          sourceUrl: 'https://example.invalid/cpic/omeprazole',
          locator: { table: 'Table 1', row: 'PM', column: null },
        },
      },
    ];

    const res = buildCdsHooksOrderSelectResponse(parsed.value, heldGuidance);
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0]!.indicator).toBe('warning');
    expect(res.cards[0]!.detail).toContain('cell-disputed');
    expect(JSON.stringify(res)).not.toContain('SECRET_UNVERIFIED_TEXT_MUST_NOT_LEAK');
    expect(JSON.stringify(res)).not.toContain('SECRET_IMPLICATION_MUST_NOT_LEAK');
  });

  it('stays completely silent ({ cards: [] }) for non-PGx drugs or unmapped non-RxNorm orders (zero alert fatigue, no text guessing)', () => {
    const nonPgx = parseCdsHooksOrderSelectRequest(makeOrderSelectRequest({ rxcuiSystem: RXNORM_SYSTEM, rxcuiCode: '161' }));
    expect(nonPgx.ok).toBe(true);
    if (!nonPgx.ok) return;
    expect(buildCdsHooksOrderSelectResponse(nonPgx.value, CLOPIDOGREL_GUIDANCE)).toEqual({ cards: [] });

    // Non-RxNorm coding (even with "clopidogrel" in free text) is never matched by text
    const nonRxNorm = parseCdsHooksOrderSelectRequest(makeOrderSelectRequest({ rxcuiCode: undefined }));
    expect(nonRxNorm.ok).toBe(true);
    if (!nonRxNorm.ok) return;
    expect(nonRxNorm.value.orders).toEqual([]);
    expect(nonRxNorm.value.unmappedOrderIds).toEqual(['medreq-1']);
    expect(buildCdsHooksOrderSelectResponse(nonRxNorm.value, CLOPIDOGREL_GUIDANCE)).toEqual({ cards: [] });
  });

  it('refuses cross-patient MedicationRequest or Condition references and malformed payloads', () => {
    const crossPatientOrder = parseCdsHooksOrderSelectRequest(
      makeOrderSelectRequest({
        patientId: 'syn-patient-1',
        orderSubject: 'Patient/syn-patient-OTHER',
        rxcuiCode: 'syn-rxcui-clopidogrel',
      }),
    );
    expect(crossPatientOrder).toEqual({ ok: false, reason: 'patient-mismatch' });

    const crossPatientCond = parseCdsHooksOrderSelectRequest(
      makeOrderSelectRequest({
        patientId: 'syn-patient-1',
        rxcuiCode: 'syn-rxcui-clopidogrel',
        conditionCode: '415070008',
        conditionSubject: 'Patient/syn-patient-OTHER',
      }),
    );
    expect(crossPatientCond).toEqual({ ok: false, reason: 'patient-mismatch' });

    expect(parseCdsHooksOrderSelectRequest({ hook: 'patient-view' })).toEqual({ ok: false, reason: 'invalid-request' });
    expect(parseCdsHooksOrderSelectRequest(null)).toEqual({ ok: false, reason: 'invalid-request' });
  });
});
