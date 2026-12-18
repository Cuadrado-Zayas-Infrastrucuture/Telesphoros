import { deterministicUrnUuid } from '../call-parser';
import { pgxLabOrderRequestSchema, type PgxLabOrderRequest } from '../contracts';
import { HGNC_SYSTEM, LOINC_SYSTEM, PGX_LOINC_CODES, resolveAllowlistedGene, SNOMED_SYSTEM, SPECIMEN_SNOMED_CODES, TELESPHOROS_NAMESPACE } from '../terminology';

export interface FhirOrderBundle {
  readonly resourceType: 'Bundle';
  readonly type: 'transaction';
  readonly meta: {
    readonly tag: readonly { readonly system: string; readonly code: string }[];
  };
  readonly identifier: {
    readonly system: string;
    readonly value: string;
  };
  readonly timestamp: string;
  readonly entry: readonly {
    readonly fullUrl: string;
    readonly resource: Record<string, unknown>;
    readonly request: { readonly method: 'POST'; readonly url: string };
  }[];
}

/**
 * Builds a deterministic FHIR R4 transaction Bundle (`ServiceRequest`, `Task`,
 * `Specimen`, `Patient`, `Practitioner`) for ordering a PGx laboratory panel.
 *
 * Pure function: no network calls, no random UUIDs (URNs are derived via SHA-256
 * of `orderId` + resource role so retries are byte-identical).
 */
export function buildFhirPgxOrderBundle(input: PgxLabOrderRequest): FhirOrderBundle {
  const req = pgxLabOrderRequestSchema.parse(input);
  const specimenCoding = SPECIMEN_SNOMED_CODES[req.specimenType];
  const resolvedGenes = req.targetGenes.map((symbol) => {
    const resolved = resolveAllowlistedGene(symbol);
    if (!resolved) {
      throw new Error(`Unallowlisted gene in PGx order: ${symbol}`);
    }
    return resolved;
  });

  const patientUrl = deterministicUrnUuid(`${req.orderId}:Patient`);
  const practitionerUrl = deterministicUrnUuid(`${req.orderId}:Practitioner`);
  const specimenUrl = deterministicUrnUuid(`${req.orderId}:Specimen`);
  const serviceRequestUrl = deterministicUrnUuid(`${req.orderId}:ServiceRequest`);
  const taskUrl = deterministicUrnUuid(`${req.orderId}:Task`);

  const tags = req.synthetic
    ? [{ system: `${TELESPHOROS_NAMESPACE}/tags`, code: 'synthetic-not-for-clinical-use' }]
    : [{ system: `${TELESPHOROS_NAMESPACE}/tags`, code: 'clinical-use-not-approved' }];

  const patientResource: Record<string, unknown> = {
    resourceType: 'Patient',
    identifier: [{ system: `${TELESPHOROS_NAMESPACE}/tenants/${req.tenantId}/patients`, value: req.patientRef }],
    ...(req.patientDob ? { birthDate: req.patientDob } : {}),
  };

  const practitionerIdentifiers: Record<string, string>[] = [{ system: `${TELESPHOROS_NAMESPACE}/tenants/${req.tenantId}/practitioners`, value: req.practitionerRef }];
  if (req.practitionerNpi) {
    practitionerIdentifiers.push({ system: 'http://hl7.org/fhir/sid/us-npi', value: req.practitionerNpi });
  }
  const practitionerResource: Record<string, unknown> = {
    resourceType: 'Practitioner',
    identifier: practitionerIdentifiers,
  };

  const specimenResource: Record<string, unknown> = {
    resourceType: 'Specimen',
    identifier: [{ system: `${TELESPHOROS_NAMESPACE}/orders/${req.orderId}/specimen`, value: `${req.orderId}-spm-1` }],
    type: {
      coding: [{ system: SNOMED_SYSTEM, code: specimenCoding.code, display: specimenCoding.display }],
      text: specimenCoding.display,
    },
    subject: { reference: patientUrl },
  };

  const serviceRequestResource: Record<string, unknown> = {
    resourceType: 'ServiceRequest',
    identifier: [{ system: `${TELESPHOROS_NAMESPACE}/placer-order`, value: req.orderId }],
    requisition: { system: `${TELESPHOROS_NAMESPACE}/requisition`, value: req.orderId },
    status: 'active',
    intent: 'order',
    category: [
      {
        coding: [{ system: SNOMED_SYSTEM, code: '108252007', display: 'Laboratory procedure' }],
      },
    ],
    priority: req.priority,
    code: {
      coding: [
        { system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.code, display: PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.publishedName },
        { system: `${TELESPHOROS_NAMESPACE}/panels`, code: req.panelCode, display: req.panelDisplay },
      ],
      text: req.panelDisplay,
    },
    subject: { reference: patientUrl },
    authoredOn: req.authoredOn,
    requester: { reference: practitionerUrl },
    specimen: [{ reference: specimenUrl }],
    orderDetail: resolvedGenes.map((g) => ({
      coding: [{ system: HGNC_SYSTEM, code: g.hgncId, display: g.symbol }],
      text: `${g.symbol} (${g.hgncId})`,
    })),
    extension: [
      { url: `${TELESPHOROS_NAMESPACE}/StructureDefinition/consent-record-id`, valueString: req.consentRecordId },
      { url: `${TELESPHOROS_NAMESPACE}/StructureDefinition/tat-sla-tier`, valueString: req.tatTier },
      { url: `${TELESPHOROS_NAMESPACE}/StructureDefinition/ordering-organization`, valueString: req.orderingOrganization },
      ...(req.callbackEndpointId ? [{ url: `${TELESPHOROS_NAMESPACE}/StructureDefinition/callback-endpoint-id`, valueString: req.callbackEndpointId }] : []),
    ],
    note: [
      {
        text: `Telesphoros PGx order (${req.tatTier}). Targets: ${resolvedGenes.map((g) => `${g.symbol}[${g.hgncId}]`).join(', ')}. Consent: ${req.consentRecordId}.`,
      },
    ],
  };

  const taskResource: Record<string, unknown> = {
    resourceType: 'Task',
    identifier: [{ system: `${TELESPHOROS_NAMESPACE}/order-task`, value: `${req.orderId}-task` }],
    status: 'requested',
    intent: 'order',
    priority: req.priority,
    businessStatus: {
      coding: [{ system: `${TELESPHOROS_NAMESPACE}/tat-tier`, code: req.tatTier }],
      text: req.tatTier,
    },
    focus: { reference: serviceRequestUrl },
    for: { reference: patientUrl },
    authoredOn: req.authoredOn,
    requester: { reference: practitionerUrl },
  };

  return {
    resourceType: 'Bundle',
    type: 'transaction',
    meta: { tag: tags },
    identifier: { system: `${TELESPHOROS_NAMESPACE}/order-bundle`, value: req.orderId },
    timestamp: req.authoredOn,
    entry: [
      { fullUrl: patientUrl, resource: patientResource, request: { method: 'POST', url: 'Patient' } },
      { fullUrl: practitionerUrl, resource: practitionerResource, request: { method: 'POST', url: 'Practitioner' } },
      { fullUrl: specimenUrl, resource: specimenResource, request: { method: 'POST', url: 'Specimen' } },
      { fullUrl: serviceRequestUrl, resource: serviceRequestResource, request: { method: 'POST', url: 'ServiceRequest' } },
      { fullUrl: taskUrl, resource: taskResource, request: { method: 'POST', url: 'Task' } },
    ],
  };
}
