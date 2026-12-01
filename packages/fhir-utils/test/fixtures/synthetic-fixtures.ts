import { FHIR_GENOMIC_REPORT_PROFILE, FHIR_GENOTYPE_PROFILE, HGNC_SYSTEM, LOINC_SYSTEM, PGX_LOINC_CODES, TELESPHOROS_NAMESPACE, type PgxLabOrderRequest } from '../../src/index';

export const SYNTHETIC_PDF_BYTES = Buffer.from('%PDF-1.4\n% SYNTHETIC ONLY - NOT FOR CLINICAL USE\n%%EOF\n', 'utf8');
export const SYNTHETIC_PDF_BASE64 = SYNTHETIC_PDF_BYTES.toString('base64');

export const SYNTHETIC_ORDER_REQUEST: PgxLabOrderRequest = {
  orderId: 'syn-ord-2026-12-01-0001',
  tenantId: 'syn-tenant-alpha',
  patientRef: 'syn-pat-000001',
  patientDob: '1980-01-15',
  practitionerRef: 'syn-prac-0001',
  practitionerNpi: '1234567890',
  orderingOrganization: 'Synthetic Clinic Alpha',
  panelCode: 'TEL-PGX-CORE-18',
  panelDisplay: 'Synthetic Core Pharmacogenomics Panel',
  targetGenes: ['CYP2C19', 'CYP2D6', 'SLCO1B1', 'VKORC1'],
  specimenType: 'buccal-swab',
  priority: 'urgent',
  tatTier: 'expedited-48h',
  consentRecordId: 'syn-consent-0001',
  authoredOn: '2026-12-01T10:00:00Z',
  callbackEndpointId: 'syn-webhook-01',
  synthetic: true,
  clinicalUse: 'not-approved',
};

export function makeSyntheticFhirResultBundle() {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: [
      {
        fullUrl: 'urn:uuid:rep-1',
        resource: {
          resourceType: 'DiagnosticReport',
          id: 'syn-dr-001',
          meta: { profile: [FHIR_GENOMIC_REPORT_PROFILE] },
          identifier: [
            { system: `${TELESPHOROS_NAMESPACE}/placer-order`, value: 'syn-ord-2026-12-01-0001' },
            { system: 'https://syn-lab.example/filler-order', value: 'syn-fill-9901' },
          ],
          status: 'final',
          code: {
            coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT, display: 'Genetic analysis summary panel' }],
          },
          subject: { reference: 'Patient/syn-pat-000001' },
          performer: [{ reference: 'Organization/syn-clia-lab-01' }],
          issued: '2026-12-01T14:30:00Z',
          result: [{ reference: 'Observation/syn-panel-1' }, { reference: 'Observation/syn-method-1' }],
          note: [
            {
              text: 'SYNTHETIC ONLY. Reference assembly GRCh38, PharmVar v6.1. Rare structural hybrids not explicitly targeted are excluded.',
            },
          ],
        },
      },
      {
        fullUrl: 'urn:uuid:obs-panel-1',
        resource: {
          resourceType: 'Observation',
          id: 'syn-panel-1',
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.MASTER_GENETIC_PANEL }] },
          hasMember: [{ reference: 'Observation/syn-obs-cyp2c19' }, { reference: 'Observation/syn-obs-cyp2d6' }, { reference: 'Observation/syn-obs-slco1b1' }],
        },
      },
      {
        fullUrl: 'urn:uuid:obs-method-1',
        resource: {
          resourceType: 'Observation',
          id: 'syn-method-1',
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.ASSAY_METHOD }] },
          valueString: 'Targeted NGS + TaqMan CYP2D6 CNV (Synthetic)',
        },
      },
      {
        fullUrl: 'urn:uuid:obs-cyp2c19',
        resource: {
          resourceType: 'Observation',
          id: 'syn-obs-cyp2c19',
          meta: { profile: [FHIR_GENOTYPE_PROFILE] },
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENOTYPE_DISPLAY }] },
          valueCodeableConcept: { text: 'CYP2C19 *1/*2' },
          component: [
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENE_STUDIED }] },
              valueCodeableConcept: { coding: [{ system: HGNC_SYSTEM, code: 'HGNC:2621', display: 'CYP2C19' }] },
            },
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.METABOLIZER_PHENOTYPE }] },
              valueCodeableConcept: { text: 'Intermediate Metabolizer' },
            },
          ],
          note: [{ text: 'GRCh38 PharmVar v6.1 synthetic limitation: alleles *2, *3, *17 tested.' }],
        },
      },
      {
        fullUrl: 'urn:uuid:obs-cyp2d6',
        resource: {
          resourceType: 'Observation',
          id: 'syn-obs-cyp2d6',
          meta: { profile: [FHIR_GENOTYPE_PROFILE] },
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.STAR_ALLELE_DIPLOTYPE }] },
          valueCodeableConcept: { text: '*1/*2x2' },
          component: [
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENE_STUDIED }] },
              valueCodeableConcept: { coding: [{ system: HGNC_SYSTEM, code: 'HGNC:2625', display: 'CYP2D6' }] },
            },
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.COPY_NUMBER }] },
              valueInteger: 3,
            },
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.METABOLIZER_PHENOTYPE }] },
              valueCodeableConcept: { text: 'Ultrarapid Metabolizer' },
            },
          ],
          note: [{ text: 'CNV assay distinguishes 0, 1, 2, >=3 copies; rare *36+*10 tandem not phased.' }],
        },
      },
      {
        fullUrl: 'urn:uuid:obs-slco1b1',
        resource: {
          resourceType: 'Observation',
          id: 'syn-obs-slco1b1',
          meta: { profile: [FHIR_GENOTYPE_PROFILE] },
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENOTYPE_DISPLAY }] },
          valueCodeableConcept: { text: '*1/*5' },
          component: [
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENE_STUDIED }] },
              valueCodeableConcept: { coding: [{ system: HGNC_SYSTEM, code: 'HGNC:10959', display: 'SLCO1B1' }] },
            },
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.METABOLIZER_PHENOTYPE }] },
              valueCodeableConcept: { text: 'Decreased Function' },
            },
          ],
        },
      },
      {
        fullUrl: 'urn:uuid:doc-pdf-1',
        resource: {
          resourceType: 'DocumentReference',
          id: 'syn-pdf-001',
          status: 'current',
          description: 'Synthetic PGx Lab PDF Report',
          content: [
            {
              attachment: {
                contentType: 'application/pdf',
                title: 'syn-pgx-report.pdf',
                data: SYNTHETIC_PDF_BASE64,
              },
            },
          ],
        },
      },
    ],
  };
}

export function makeSyntheticHl7OruR01(): string {
  const segments = [
    'MSH|^~\\&|SYN_PGX_LAB|SYN_FACILITY|TELESPHOROS|syn-tenant-alpha|20261201143000||ORU^R01^ORU_R01|MSG-SYN-0001|T|2.5.1',
    'PID|1||syn-pat-000001^^^TELESPHOROS||SYNTHETIC^PATIENT||19800115',
    'OBR|1|syn-ord-2026-12-01-0001|syn-fill-9901|51969-4^Genetic analysis summary panel^LN|||20261201100000|||||||||||||||20261201143000|||F',
    'NTE|1|L|SYNTHETIC ONLY. GRCh38 PharmVar v6.1. Targeted alleles only; rare structural variants excluded.',
    'OBX|1|ST|82122-3^Assay Method^LN||Targeted NGS + TaqMan CNV (Synthetic)||||||F',
    'OBX|2|CWE|48018-6^Gene Studied^LN|1|HGNC:2621^CYP2C19^HGNC||||||F',
    'OBX|3|ST|81263-6^Star Allele Diplotype^LN|1|*1/*2||||||F',
    'OBX|4|ST|81252-9^Phenotype^LN|1|Intermediate Metabolizer||||||F',
    'NTE|2|L|CYP2C19 alleles *2, *3, *17 assayed.',
    'OBX|5|CWE|48018-6^Gene Studied^LN|2|HGNC:2625^CYP2D6^HGNC||||||F',
    'OBX|6|ST|81263-6^Star Allele Diplotype^LN|2|*1/*2x2||||||F',
    'OBX|7|NM|82309-6^Copy Number^LN|2|3||||||F',
    'OBX|8|ST|81252-9^Phenotype^LN|2|Ultrarapid Metabolizer||||||F',
    `OBX|9|ED|51969-4^Synthetic PDF Report^LN||SYN_LAB^application^pdf^Base64^${SYNTHETIC_PDF_BASE64}||||||F`,
  ];
  return `${segments.join('\r')}\r`;
}
