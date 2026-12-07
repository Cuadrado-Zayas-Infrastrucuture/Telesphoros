import { createHash } from 'node:crypto';
import { z } from 'zod';
import { TELESPHOROS_NAMESPACE } from '../terminology';
import type { CdsHooksCard, CdsHooksLink, CdsHooksResponse, CdsParsedIndication } from './cds-hooks-order-select';

const RXNORM_SYSTEM = 'http://www.nlm.nih.gov/research/umls/rxnorm';
const SYNTHETIC_RXCUI_SYSTEM = 'https://telesphoros.app/synthetic-rxcui';
const SNOMED_SYSTEM = 'http://snomed.info/sct';
const ICD10_SYSTEMS = new Set(['http://hl7.org/fhir/sid/icd-10-cm', 'http://hl7.org/fhir/sid/icd-10']);

const NUMERIC_RXCUI = /^[1-9][0-9]{0,15}$/;
const SYNTHETIC_RXCUI = /^syn-rxcui-[a-z0-9][a-z0-9-]{0,39}$/;
const FHIR_ID = /^[A-Za-z0-9.-]{1,64}$/;
const NON_CLINICAL_DISCLOSURE = 'Synthetic / Not approved for clinical use. This does not mean it is safe.';
const CDS_SOURCE_LABEL = 'Telesphoros PGx Pre-Test Gatekeeper (Synthetic — Not for Clinical Use)';

/** CDS Hooks 2.0 discovery descriptor for `patient-view` PGx pre-test medical necessity gatekeeping. */
export const CDS_HOOKS_PATIENT_VIEW_SERVICE = {
  hook: 'patient-view',
  id: 'telesphoros-pgx-patient-view',
  title: 'Telesphoros PGx Pre-Test Medical Necessity Gatekeeper (Synthetic)',
  description:
    'Deterministic, fail-closed pre-test PGx LCD medical necessity check on chart open for untested patients on high-risk CPIC Level A medications. Synthetic only; not approved for clinical use.',
  prefetch: {
    patient: 'Patient/{{context.patientId}}',
    conditions: 'Condition?patient={{context.patientId}}&clinical-status=active',
    medications: 'MedicationRequest?patient={{context.patientId}}&status=active',
  },
} as const;

const codingSchema = z.object({
  system: z.string().min(1).max(256).optional(),
  code: z.string().min(1).max(64).optional(),
  display: z.string().max(200).optional(),
});

const codeableConceptSchema = z.object({
  coding: z.array(codingSchema).max(20).optional(),
  text: z.string().max(300).optional(),
});

const conditionSchema = z.object({
  resourceType: z.literal('Condition'),
  id: z.string().regex(FHIR_ID).optional(),
  clinicalStatus: codeableConceptSchema.optional(),
  subject: z.object({ reference: z.string().min(1).max(128).optional() }).optional(),
  code: codeableConceptSchema.optional(),
});

const medicationRequestSchema = z.object({
  resourceType: z.literal('MedicationRequest'),
  id: z.string().regex(FHIR_ID).optional(),
  status: z.string().max(40).optional(),
  subject: z.object({ reference: z.string().min(1).max(128).optional() }).optional(),
  medicationCodeableConcept: codeableConceptSchema.optional(),
});

const bundleSchema = z.object({
  resourceType: z.literal('Bundle'),
  entry: z
    .array(z.object({ resource: z.unknown() }))
    .max(50)
    .optional(),
});

const patientViewRequestSchema = z.object({
  hook: z.literal('patient-view'),
  hookInstance: z.string().min(1).max(128),
  context: z.object({
    userId: z.string().min(1).max(128),
    patientId: z.string().regex(FHIR_ID),
    encounterId: z.string().regex(FHIR_ID).optional(),
  }),
  prefetch: z
    .object({
      patient: z
        .object({
          resourceType: z.literal('Patient'),
          id: z.string().regex(FHIR_ID).optional(),
        })
        .optional(),
      conditions: bundleSchema.optional(),
      medications: bundleSchema.optional(),
    })
    .optional(),
});

export interface CdsParsedPatientView {
  readonly hookInstance: string;
  readonly userId: string;
  readonly patientId: string;
  readonly encounterId?: string;
  readonly indications: readonly CdsParsedIndication[];
  readonly activeMedicationRxcuis: readonly string[];
}

export type CdsPatientViewParseResult =
  { readonly ok: true; readonly value: CdsParsedPatientView } | { readonly ok: false; readonly reason: 'invalid-request' | 'patient-mismatch' };

/** Public contract for a payer LCD / medical necessity pre-test PGx rule. */
export interface CdsPreTestLcdRule {
  readonly ruleId: string;
  readonly lcdPolicyId: string;
  readonly clinicalDomain: string;
  readonly requiredGenes: readonly string[];
  readonly triggerMedicationRxcuis: readonly string[];
  readonly qualifyingIcd10Prefixes: readonly string[];
  readonly cptCodes: readonly string[];
  readonly panelCode: string;
  readonly panelDisplay: string;
  readonly tatTier: 'standard-5d' | 'expedited-48h' | 'rapid-24h';
  readonly attestationTemplate: string;
}

export interface CdsPatientViewResponseOptions {
  /** Genes for which the patient already has a valid, non-retracted PGx result. */
  readonly existingTestedGenes?: readonly string[];
  readonly smartAppUrl?: string;
}

function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function extractRxcui(concept: z.infer<typeof codeableConceptSchema> | undefined): string | null {
  if (!concept?.coding) return null;
  for (const coding of concept.coding) {
    if (!coding.system || !coding.code) continue;
    if (coding.system === RXNORM_SYSTEM && NUMERIC_RXCUI.test(coding.code)) return coding.code;
    if (coding.system === SYNTHETIC_RXCUI_SYSTEM && SYNTHETIC_RXCUI.test(coding.code)) return coding.code;
  }
  return null;
}

function isConditionActive(condition: z.infer<typeof conditionSchema>): boolean {
  const codings = condition.clinicalStatus?.coding;
  if (!codings || codings.length === 0) return true;
  return codings.some((c) => c.code === 'active');
}

/**
 * Pure, fail-closed parser for a CDS Hooks 2.0 `patient-view` request.
 * Enforces exact `Patient/{patientId}` subject alignment across `prefetch.patient`,
 * `prefetch.conditions`, and `prefetch.medications`.
 */
export function parseCdsHooksPatientViewRequest(raw: unknown): CdsPatientViewParseResult {
  const parsed = patientViewRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid-request' };
  const { hookInstance, context, prefetch } = parsed.data;
  const expectedPatientRef = `Patient/${context.patientId}`;

  if (prefetch?.patient?.id !== undefined && prefetch.patient.id !== context.patientId) {
    return { ok: false, reason: 'patient-mismatch' };
  }

  const indications: CdsParsedIndication[] = [];
  const seenIndications = new Set<string>();
  const activeMedicationRxcuis: string[] = [];
  const seenMeds = new Set<string>();

  for (const entry of prefetch?.conditions?.entry ?? []) {
    const cond = conditionSchema.safeParse(entry.resource);
    if (!cond.success) continue;
    if (cond.data.subject?.reference !== undefined && cond.data.subject.reference !== expectedPatientRef) {
      return { ok: false, reason: 'patient-mismatch' };
    }
    if (!isConditionActive(cond.data)) continue;
    for (const coding of cond.data.code?.coding ?? []) {
      if (!coding.system || !coding.code) continue;
      let system: 'snomed' | 'icd10' | null = null;
      if (coding.system === SNOMED_SYSTEM) system = 'snomed';
      else if (ICD10_SYSTEMS.has(coding.system)) system = 'icd10';
      if (!system) continue;
      const key = `${system}:${coding.code.toLowerCase()}`;
      if (!seenIndications.has(key)) {
        seenIndications.add(key);
        indications.push({ system, code: coding.code });
      }
    }
  }

  for (const entry of prefetch?.medications?.entry ?? []) {
    const med = medicationRequestSchema.safeParse(entry.resource);
    if (!med.success) continue;
    if (med.data.subject?.reference !== undefined && med.data.subject.reference !== expectedPatientRef) {
      return { ok: false, reason: 'patient-mismatch' };
    }
    if (med.data.status !== undefined && med.data.status !== 'active') continue;
    const rxcui = extractRxcui(med.data.medicationCodeableConcept);
    if (rxcui && !seenMeds.has(rxcui)) {
      seenMeds.add(rxcui);
      activeMedicationRxcuis.push(rxcui);
    }
  }

  return {
    ok: true,
    value: {
      hookInstance,
      userId: context.userId,
      patientId: context.patientId,
      ...(context.encounterId ? { encounterId: context.encounterId } : {}),
      indications,
      activeMedicationRxcuis,
    },
  };
}

function matchesIcd10Prefix(code: string, prefixes: readonly string[]): boolean {
  const upper = code.trim().toUpperCase();
  return prefixes.some((prefix) => upper.startsWith(prefix.trim().toUpperCase()));
}

/**
 * Evaluates pre-test PGx LCD medical necessity rules for `patient-view` and emits
 * non-directive `info` cards with 1-click FHIR `ServiceRequest` order suggestions
 * only when:
 * 1. The patient has an active qualifying ICD-10-CM diagnosis,
 * 2. The patient has an active trigger RxNorm medication, and
 * 3. At least one required gene is not yet present in `existingTestedGenes`.
 */
export function buildCdsHooksPatientViewResponse(
  parsed: CdsParsedPatientView,
  lcdRules: readonly CdsPreTestLcdRule[],
  options: CdsPatientViewResponseOptions = {},
): CdsHooksResponse {
  const testedSet = new Set((options.existingTestedGenes ?? []).map((g) => g.toUpperCase()));
  const activeMedSet = new Set(parsed.activeMedicationRxcuis);
  const icd10Codes = parsed.indications.filter((i) => i.system === 'icd10').map((i) => i.code);
  const links: readonly CdsHooksLink[] | undefined = options.smartAppUrl
    ? [{ label: 'Review PGx pre-test LCD criteria in Telesphoros', url: options.smartAppUrl, type: 'smart' }]
    : undefined;

  const cards: CdsHooksCard[] = [];

  for (const rule of lcdRules) {
    const missingGenes = rule.requiredGenes.filter((g) => !testedSet.has(g.toUpperCase()));
    if (missingGenes.length === 0) continue;

    const matchedRxcui = rule.triggerMedicationRxcuis.find((rxcui) => activeMedSet.has(rxcui));
    if (!matchedRxcui) continue;

    const matchedIcd10 = icd10Codes.find((code) => matchesIcd10Prefix(code, rule.qualifyingIcd10Prefixes));
    if (!matchedIcd10) continue;

    const attestation = rule.attestationTemplate.replaceAll('{icd10}', matchedIcd10).replaceAll('{rxcui}', matchedRxcui).replaceAll('{genes}', missingGenes.join(', '));

    const priority = rule.tatTier === 'rapid-24h' ? 'stat' : rule.tatTier === 'expedited-48h' ? 'urgent' : 'routine';
    const serviceRequestResource: Record<string, unknown> = {
      resourceType: 'ServiceRequest',
      status: 'draft',
      intent: 'order',
      priority,
      subject: { reference: `Patient/${parsed.patientId}` },
      code: {
        coding: [
          {
            system: `${TELESPHOROS_NAMESPACE}/pgx-panels`,
            code: rule.panelCode,
            display: rule.panelDisplay,
          },
        ],
        text: rule.panelDisplay,
      },
      reasonCode: [
        {
          coding: [{ system: 'http://hl7.org/fhir/sid/icd-10-cm', code: matchedIcd10 }],
        },
      ],
      note: [{ text: attestation }],
    };

    cards.push({
      uuid: deterministicUuid(`${parsed.hookInstance}:${parsed.patientId}:lcd:${rule.ruleId}:${matchedIcd10}:${matchedRxcui}`),
      summary: `PGx Pre-Test Eligible (${rule.lcdPolicyId}): Consider ${rule.panelDisplay} (${missingGenes.join(', ')})`,
      detail: [
        `Medical necessity basis: Active diagnosis ${matchedIcd10} with active RxCUI ${matchedRxcui} meets ${rule.lcdPolicyId} (${rule.clinicalDomain}; CPT: ${rule.cptCodes.join(', ')}).`,
        `Untested required genes: ${missingGenes.join(', ')}.`,
        `Attestation: ${attestation}`,
        NON_CLINICAL_DISCLOSURE,
      ].join(' '),
      indicator: 'info',
      source: { label: CDS_SOURCE_LABEL },
      selectionBehavior: 'at-most-one',
      suggestions: [
        {
          label: `Order ${rule.panelDisplay} (${rule.tatTier}, CPT ${rule.cptCodes.join('/')})`,
          uuid: deterministicUuid(`${parsed.hookInstance}:${parsed.patientId}:lcd-order:${rule.ruleId}`),
          isRecommended: false,
          actions: [
            {
              type: 'create',
              description: `Create draft PGx ServiceRequest for ${rule.panelDisplay}`,
              resource: serviceRequestResource,
            },
          ],
        },
      ],
      ...(links ? { links } : {}),
    });
  }

  return { cards };
}
