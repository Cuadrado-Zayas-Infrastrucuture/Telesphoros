import { describe, expect, it } from 'vitest';
import { buildCdsHooksOrderSignResponse, CDS_HOOKS_ORDER_SIGN_SERVICE, parseCdsHooksOrderSignRequest, type CdsGeneModifierInput, type CdsPgxGuidanceInput } from '../src/index';

const RXNORM_SYSTEM = 'http://www.nlm.nih.gov/research/umls/rxnorm';
const SYNTHETIC_RXCUI_SYSTEM = 'https://telesphoros.app/synthetic-rxcui';

function makeOrderSignRequest(
  overrides: {
    patientId?: string;
    draftRxcui?: string;
    draftSystem?: string;
    draftSubject?: string;
    activeMedRxcui?: string;
    activeMedStatus?: string;
    activeMedSubject?: string;
  } = {},
) {
  const patientId = overrides.patientId ?? 'syn-patient-1';
  return {
    hook: 'order-sign',
    hookInstance: '55555555-5555-4555-8555-555555555555',
    context: {
      userId: 'Practitioner/syn-doc-1',
      patientId,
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
              subject: { reference: overrides.draftSubject ?? `Patient/${patientId}` },
              medicationCodeableConcept: {
                coding: [
                  {
                    system: overrides.draftSystem ?? SYNTHETIC_RXCUI_SYSTEM,
                    code: overrides.draftRxcui ?? 'syn-rxcui-codeine',
                  },
                ],
              },
            },
          },
        ],
      },
    },
    prefetch: {
      patient: { resourceType: 'Patient', id: patientId, birthDate: '1980-03-10' },
      ...(overrides.activeMedRxcui
        ? {
            medications: {
              resourceType: 'Bundle',
              type: 'searchset',
              entry: [
                {
                  resource: {
                    resourceType: 'MedicationRequest',
                    id: 'active-fluoxetine-1',
                    status: overrides.activeMedStatus ?? 'active',
                    intent: 'order',
                    subject: { reference: overrides.activeMedSubject ?? `Patient/${patientId}` },
                    medicationCodeableConcept: {
                      coding: [{ system: RXNORM_SYSTEM, code: overrides.activeMedRxcui }],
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

const CODEINE_GUIDANCE: CdsPgxGuidanceInput[] = [
  {
    rxcui: 'syn-rxcui-codeine',
    drug: 'codeine',
    genes: ['CYP2D6'],
    outcome: 'shown',
    strength: 'Optional',
    recommendationText: 'Synthetic ontology: standard codeine dosing for CYP2D6 Normal Metabolizer.',
    implication: 'Synthetic implication: normal morphine formation.',
    reasonCode: null,
    citation: {
      guidelineId: 'codeine-cyp2d6',
      guidelineVersion: 'synthetic-ontology-1',
      sourceUrl: 'https://example.invalid/cpic/codeine',
      locator: { table: 'Table Codeine-1', row: 'Normal Metabolizer', column: null },
    },
  },
];

const GENE_MODIFIERS: CdsGeneModifierInput[] = [
  {
    rxcui: '4493',
    ingredient: 'fluoxetine',
    gene: 'CYP2D6',
    effect: 'inhibitor',
    strength: 'strong',
  },
  {
    rxcui: '7646',
    ingredient: 'omeprazole',
    gene: 'CYP2C19',
    effect: 'inhibitor',
    strength: 'moderate',
  },
];

describe('CDS Hooks 2.0 order-sign + phenoconversion modifier notices', () => {
  it('publishes a valid order-sign discovery descriptor including active medications prefetch', () => {
    expect(CDS_HOOKS_ORDER_SIGN_SERVICE).toMatchObject({
      hook: 'order-sign',
      id: 'telesphoros-pgx-order-sign',
      prefetch: {
        patient: 'Patient/{{context.patientId}}',
        conditions: 'Condition?patient={{context.patientId}}&clinical-status=active',
        medications: 'MedicationRequest?patient={{context.patientId}}&status=active',
      },
    });
  });

  it('appends a deterministic phenoconversion notice and upgrades info -> warning when an active strong inhibitor affects the order gene', () => {
    const parsed = parseCdsHooksOrderSignRequest(makeOrderSignRequest({ activeMedRxcui: '4493', activeMedStatus: 'active' }), { asOfDate: '2026-12-07' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.activeMedicationRxcuis).toEqual(['4493']);

    const res = buildCdsHooksOrderSignResponse(parsed.value, CODEINE_GUIDANCE, {
      geneModifiers: GENE_MODIFIERS,
      smartAppUrl: 'http://127.0.0.1:8767/smart/evidence',
    });
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0]!.indicator).toBe('warning');
    // Preserves verbatim genetic guidance without inferring a new phenotype
    expect(res.cards[0]!.detail).toContain('Synthetic ontology: standard codeine dosing for CYP2D6 Normal Metabolizer.');
    // Appends explicit non-inferential phenoconversion notice
    expect(res.cards[0]!.detail).toContain('Phenoconversion notice: active medication fluoxetine (RxCUI 4493) is a strong CYP2D6 inhibitor');
    expect(res.cards[0]!.detail).toContain('This does not mean it is safe.');
    expect(res.cards[0]!.links).toEqual([{ label: 'Inspect PGx evidence in Telesphoros', url: 'http://127.0.0.1:8767/smart/evidence', type: 'smart' }]);
  });

  it('ignores stopped/cancelled concomitant medications and modifiers for unrelated genes', () => {
    const stoppedParsed = parseCdsHooksOrderSignRequest(makeOrderSignRequest({ activeMedRxcui: '4493', activeMedStatus: 'stopped' }));
    expect(stoppedParsed.ok).toBe(true);
    if (!stoppedParsed.ok) return;
    expect(stoppedParsed.value.activeMedicationRxcuis).toEqual([]);

    const stoppedRes = buildCdsHooksOrderSignResponse(stoppedParsed.value, CODEINE_GUIDANCE, {
      geneModifiers: GENE_MODIFIERS,
    });
    expect(stoppedRes.cards).toHaveLength(1);
    expect(stoppedRes.cards[0]!.indicator).toBe('info');
    expect(stoppedRes.cards[0]!.detail).not.toContain('Phenoconversion notice');

    // Active CYP2C19 inhibitor does not attach to a CYP2D6-only codeine card
    const unrelatedParsed = parseCdsHooksOrderSignRequest(makeOrderSignRequest({ activeMedRxcui: '7646', activeMedStatus: 'active' }));
    expect(unrelatedParsed.ok).toBe(true);
    if (!unrelatedParsed.ok) return;
    const unrelatedRes = buildCdsHooksOrderSignResponse(unrelatedParsed.value, CODEINE_GUIDANCE, {
      geneModifiers: GENE_MODIFIERS,
    });
    expect(unrelatedRes.cards[0]!.detail).not.toContain('Phenoconversion notice');
  });

  it('refuses cross-patient MedicationRequest in prefetch.medications and stays silent for non-PGx draft orders', () => {
    const crossPatientMed = parseCdsHooksOrderSignRequest(
      makeOrderSignRequest({
        patientId: 'syn-patient-1',
        activeMedRxcui: '4493',
        activeMedSubject: 'Patient/syn-patient-OTHER',
      }),
    );
    expect(crossPatientMed).toEqual({ ok: false, reason: 'patient-mismatch' });

    const nonPgx = parseCdsHooksOrderSignRequest(
      makeOrderSignRequest({
        draftSystem: RXNORM_SYSTEM,
        draftRxcui: '161',
        activeMedRxcui: '4493',
      }),
    );
    expect(nonPgx.ok).toBe(true);
    if (!nonPgx.ok) return;
    expect(buildCdsHooksOrderSignResponse(nonPgx.value, CODEINE_GUIDANCE, { geneModifiers: GENE_MODIFIERS })).toEqual({ cards: [] });
  });
});
