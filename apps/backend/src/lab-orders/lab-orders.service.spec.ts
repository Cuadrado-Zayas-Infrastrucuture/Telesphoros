import crypto from 'node:crypto';
import {
  ACM_SCHEMA_VERSION,
  FHIR_GENOMIC_REPORT_PROFILE,
  HGNC_SYSTEM,
  LOINC_SYSTEM,
  PGX_INGESTION_V1_1_SCHEMA_VERSION,
  PGX_LOINC_CODES,
  TELESPHOROS_NAMESPACE,
  assayCoverageManifestSchema,
  computeAssayManifestSha256,
  sha256Hex,
  type AssayCoverageManifest,
} from '@telesphoros/fhir-utils';
import { InMemoryPatientsRepository } from '../storage/patients.repository';
import { InMemoryReportsRepository } from '../storage/reports.repository';
import type { Env } from '../config/env';
import { PipelineSwitch } from '../lab-reports/pipeline-switch';
import { InMemoryObjectStorage } from '../object-storage/in-memory-object-storage';
import { ReportsService } from '../reports/reports.service';
import { InMemoryLabOrdersRepository } from './lab-orders.repository';
import { LabOrdersService } from './lab-orders.service';

const SYNTHETIC_PDF_B64 = Buffer.from('%PDF-1.4\n% SYNTHETIC\n%%EOF\n', 'utf8').toString('base64');

function makeFhirBundle(placerOrderNumber: string, status = 'final') {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: [
      {
        fullUrl: 'urn:uuid:dr-1',
        resource: {
          resourceType: 'DiagnosticReport',
          id: 'syn-dr-1',
          meta: { profile: [FHIR_GENOMIC_REPORT_PROFILE] },
          identifier: [
            { system: `${TELESPHOROS_NAMESPACE}/placer-order`, value: placerOrderNumber },
            { system: 'https://syn-lab.example/filler-order', value: 'FILL-9001' },
          ],
          status,
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT }] },
          subject: { reference: 'Patient/syn-pat-1' },
          issued: '2026-12-01T14:30:00Z',
          result: [{ reference: 'Observation/obs-1' }],
          note: [{ text: 'SYNTHETIC ONLY. GRCh38 PharmVar v6.1. Targeted alleles only.' }],
        },
      },
      {
        fullUrl: 'urn:uuid:obs-1',
        resource: {
          resourceType: 'Observation',
          id: 'obs-1',
          status: 'final',
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.STAR_ALLELE_DIPLOTYPE }] },
          valueCodeableConcept: { text: '*1/*2' },
          component: [
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENE_STUDIED }] },
              valueCodeableConcept: { coding: [{ system: HGNC_SYSTEM, code: 'HGNC:2621', display: 'CYP2C19' }] },
            },
          ],
        },
      },
    ],
  };
}

function makeHl7Oru(placerOrderNumber: string) {
  return [
    'MSH|^~\\&|SYN_LAB|SYN_FAC|TELESPHOROS|tenant-a|20261201143000||ORU^R01^ORU_R01|CTRL-1|T|2.5.1',
    'PID|1||syn-pat-1^^^TELESPHOROS||SYNTHETIC^PATIENT',
    `OBR|1|${placerOrderNumber}|FILL-HL7-1|51969-4^Genetic analysis summary panel^LN|||20261201100000|||||||||||||||20261201143000|||F`,
    'NTE|1|L|SYNTHETIC ONLY. GRCh38 PharmVar v6.1.',
    'OBX|1|CWE|48018-6^Gene Studied^LN|1|HGNC:2625^CYP2D6^HGNC||||||F',
    'OBX|2|ST|81263-6^Star Allele Diplotype^LN|1|*1/*2x2||||||F',
    'OBX|3|NM|82309-6^Copy Number^LN|1|3||||||F',
    `OBX|4|ED|51969-4^Synthetic PDF^LN||SYN_LAB^application^pdf^Base64^${SYNTHETIC_PDF_B64}||||||F`,
  ].join('\r');
}

describe('LabOrdersService', () => {
  const tenantA = 'tenant-a';
  const tenantB = 'tenant-b';
  const actor = 'clinician-1';

  async function setup() {
    const patients = new InMemoryPatientsRepository();
    const reports = new InMemoryReportsRepository();
    const storage = new InMemoryObjectStorage();
    const reportsService = new ReportsService(
      reports,
      patients,
      storage,
      new PipelineSwitch({ NODE_ENV: 'test', LAB_REPORT_PIPELINE: 'disabled', SYNTHETIC_ASSESSMENT: 'disabled', DOWNLOAD_URL_TTL_SECONDS: 120 } as Env),
    );
    const repo = new InMemoryLabOrdersRepository();
    const service = new LabOrdersService(repo, patients, reportsService);
    const now = new Date().toISOString();
    const patient = { id: crypto.randomUUID(), tenantId: tenantA, label: 'SYN-PAT-001', createdBy: actor, createdAt: now, updatedAt: now };
    await patients.insert(patient);
    return { patients, reports, repo, service, patient, storage, reportsService };
  }

  it('creates a FHIR R4 PGx order, correlates a ready DiagnosticReport, and advances status to resulted', async () => {
    const { service, patient } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-FHIR-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19', 'CYP2D6'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'expedited-48h',
      consentRecordId: 'syn-consent-1',
    });

    expect(created.order.status).toBe('submitted');
    expect(created.order.slaTargetHours).toBe(48);
    expect(created.outboundPayload.fhirBundle?.resourceType).toBe('Bundle');
    expect(created.outboundPayload.sha256).toMatch(/^[0-9a-f]{64}$/);

    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-FHIR-001'));
    expect(receipt.status).toBe('ready');
    expect(receipt.orderId).toBe(created.order.id);
    expect(receipt.canonicalResult.findings).toHaveLength(1);
    expect(receipt.canonicalResult.findings[0]?.gene).toBe('CYP2C19');

    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.status).toBe('resulted');
    expect(fetched.order.fillerOrderNumber).toBe('FILL-9001');
    expect(fetched.order.resultedAt).not.toBeNull();
    expect(fetched.receipts).toHaveLength(1);
  });

  it('records a held ingestion receipt without advancing the order to resulted when FHIR report is preliminary', async () => {
    const { service, patient } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-HOLD-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'saliva',
      priority: 'routine',
      tatTier: 'standard-5d',
      consentRecordId: 'syn-consent-2',
    });

    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-HOLD-001', 'preliminary'));
    expect(receipt.status).toBe('held');
    expect(receipt.orderId).toBe(created.order.id);
    expect(receipt.holdReasons.map((h) => h.code)).toContain('unsupported-report-status');

    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.status).toBe('submitted');
    expect(fetched.order.resultedAt).toBeNull();
  });

  it('creates an HL7 v2 OML^O21 order and correlates a ready ORU^R01 with PDF audit attachment', async () => {
    const { service, patient } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-HL7-001',
      channel: 'hl7-v2',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2D6'],
      specimenType: 'whole-blood',
      priority: 'stat',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-3',
    });

    expect(created.order.slaTargetHours).toBe(24);
    expect(created.outboundPayload.hl7Message).toContain('OML^O21^OML_O21|ORD-HL7-001');

    const receipt = await service.ingestHl7(tenantA, actor, makeHl7Oru('ORD-HL7-001'));
    expect(receipt.status).toBe('ready');
    expect(receipt.orderId).toBe(created.order.id);
    expect(receipt.auditAttachments).toHaveLength(1);
    expect(receipt.canonicalResult.findings[0]?.copyNumber).toBe(3);

    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.status).toBe('resulted');
    expect(fetched.order.fillerOrderNumber).toBe('FILL-HL7-1');
  });

  it('enforces tenant isolation on order lookup and rejects unknown patients', async () => {
    const { service, patient } = await setup();

    await expect(
      service.createOrder(tenantA, actor, {
        patientId: crypto.randomUUID(),
        channel: 'fhir-r4',
        orderingOrganization: 'Synthetic Clinic',
        panelCode: 'TEL-PGX-1',
        panelDisplay: 'Synthetic PGx Panel',
        targetGenes: ['CYP2C19'],
        specimenType: 'buccal-swab',
        priority: 'routine',
        tatTier: 'expedited-48h',
        consentRecordId: 'syn-consent-4',
      }),
    ).rejects.toThrow(/Patient not found/);

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-ISO-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'routine',
      tatTier: 'expedited-48h',
      consentRecordId: 'syn-consent-5',
    });

    await expect(service.getOrder(tenantB, created.order.id)).rejects.toThrow(/Lab order not found/);
    expect((await service.listOrders(tenantB, { limit: 25 })).data).toEqual([]);
  });

  it('rejects unlinked orphan FHIR/HL7 receipts with 409 conflict without storing a dangling receipt', async () => {
    const { service, repo } = await setup();

    await expect(service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-DOES-NOT-EXIST'))).rejects.toMatchObject({ status: 409 });
    await expect(service.ingestHl7(tenantA, actor, makeHl7Oru('ORD-ALSO-MISSING'))).rejects.toMatchObject({ status: 409 });
    expect(await repo.listOrders(tenantA, { limit: 25 })).toEqual([]);
  });

  it('bridges a ready ingestion receipt to a linked unverified structured report without forging two-person links', async () => {
    const { service, patient, reports } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-BRIDGE-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-bridge',
    });

    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-BRIDGE-001'));
    expect(receipt.status).toBe('ready');

    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.linkedReportId).toBeTruthy();
    expect(fetched.order.slaStatus).toBe('met');

    const storedReport = await reports.findById(tenantA, fetched.order.linkedReportId!);
    expect(storedReport).toMatchObject({
      patientId: patient.id,
      tenantId: tenantA,
      type: 'structured',
      status: 'received',
    });
  });

  it('pins the canonical ingestion JSON as the linked report file, verifiable by its SHA-256', async () => {
    const { service, patient, reports, storage } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-PIN-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-pin',
    });

    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PIN-001'));
    expect(receipt.status).toBe('ready');

    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.linkedReportId).toBeTruthy();
    const storedReport = await reports.findById(tenantA, fetched.order.linkedReportId!);
    const canonicalJson = JSON.stringify(receipt.canonicalResult);
    expect(storedReport?.sha256).toBe(sha256Hex(canonicalJson));
    expect(storedReport?.sizeBytes).toBe(Buffer.byteLength(canonicalJson, 'utf8'));
    expect(storedReport?.contentType).toBe('application/json');
    // The pin stores the file's identity but does not mark the report uploaded: only a committed intake attempt may do that.
    expect(storedReport?.uploadedAt).toBeFalsy();
    expect(storedReport?.objectVersion).toBeTruthy();
    expect(storedReport?.storageKey).toContain('/canonical/');
    // The stored file verifies the same way the intake path verifies a file, and the bytes read back are the canonical JSON.
    const inspected = await storage.inspect(storedReport!.storageKey!, { version: storedReport!.objectVersion! });
    expect(inspected?.sha256).toBe(storedReport?.sha256);
    expect(inspected?.sizeBytes).toBe(storedReport?.sizeBytes);
    expect(inspected?.contentType).toBe('application/json');
    const fetchedBytes = await storage.getObject(storedReport!.storageKey!, { version: storedReport!.objectVersion!, maxBytes: 10_485_760 });
    expect(fetchedBytes?.bytes.toString('utf8')).toBe(canonicalJson);
  });

  it('pins no file for a held receipt: the order keeps no linked report', async () => {
    const { service, patient, reports } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-PIN-HOLD-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'saliva',
      priority: 'routine',
      tatTier: 'standard-5d',
      consentRecordId: 'syn-consent-pin-hold',
    });

    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PIN-HOLD-001', 'preliminary'));
    expect(receipt.status).toBe('held');
    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.linkedReportId).toBeNull();
    expect(await reports.countByPatient(tenantA, patient.id)).toBe(0);
  });

  it('replays a duplicate ready ingest onto the same pinned file, with no duplicate report or file', async () => {
    const { service, patient, reports, storage } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-PIN-DUP-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-pin-dup',
    });

    const first = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PIN-DUP-001'));
    const second = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PIN-DUP-001'));
    // The same payload, received twice: the receipts are append-only, but the report file is the first ingest's canonical JSON.
    expect(first.rawPayloadSha256).toBe(second.rawPayloadSha256);
    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.receipts).toHaveLength(2);
    expect(await reports.countByPatient(tenantA, patient.id)).toBe(1);
    const storedReport = await reports.findById(tenantA, fetched.order.linkedReportId!);
    expect(storedReport?.sha256).toBe(sha256Hex(JSON.stringify(first.canonicalResult)));
    const fetchedBytes = await storage.getObject(storedReport!.storageKey!, { version: storedReport!.objectVersion!, maxBytes: 10_485_760 });
    expect(fetchedBytes?.bytes.toString('utf8')).toBe(JSON.stringify(first.canonicalResult));
  });

  it('fails a ready ingest when the store assigns no version, and a retry repairs the shell', async () => {
    const { service, patient, reports, storage } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-PIN-NOVER-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-pin-nover',
    });

    storage.versioned = false;
    await expect(service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PIN-NOVER-001'))).rejects.toMatchObject({ status: 503 });
    const failed = await service.getOrder(tenantA, created.order.id);
    expect(failed.order.status).toBe('submitted');
    expect(failed.order.linkedReportId).toBeNull();
    // The shell was registered before the pin failed, but it holds no file.
    const shells = await reports.list(tenantA, { offset: 0, limit: 10 }, { patientId: patient.id });
    expect(shells.items).toHaveLength(1);
    expect(shells.items[0]?.uploadedAt).toBeFalsy();

    storage.versioned = true;
    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PIN-NOVER-001'));
    expect(receipt.status).toBe('ready');
    const repaired = await service.getOrder(tenantA, created.order.id);
    expect(repaired.order.status).toBe('resulted');
    expect(repaired.order.linkedReportId).toBe(shells.items[0]?.id);
    const storedReport = await reports.findById(tenantA, repaired.order.linkedReportId!);
    expect(storedReport?.sha256).toBe(sha256Hex(JSON.stringify(receipt.canonicalResult)));
  });

  it('computes TAT SLA remaining hours and status (on-track, at-risk, breached) and records TAT breach stamps', async () => {
    const { service, repo, patient } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-TAT-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'stat',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-tat',
    });

    const twentyHoursAgo = new Date(Date.now() - 20 * 3_600_000).toISOString();
    await repo.createOrder({
      ...created.order,
      id: crypto.randomUUID(),
      orderNumber: 'ORD-TAT-RISK',
      submittedAt: twentyHoursAgo,
      createdAt: twentyHoursAgo,
      updatedAt: twentyHoursAgo,
    });
    const listed = (await service.listOrders(tenantA, { limit: 25 })).data;
    const atRisk = listed.find((o) => o.orderNumber === 'ORD-TAT-RISK');
    expect(atRisk?.slaStatus).toBe('at-risk');

    expect(created.order.slaStatus).toBe('on-track');
    expect(created.order.slaRemainingHours).toBeGreaterThan(23);

    const overdueNow = new Date(Date.parse(created.order.submittedAt!) + 26 * 3_600_000).toISOString();
    const sweep = await service.sweepTatBreaches(tenantA, overdueNow);
    expect(sweep.breachedCount).toBe(2);
    expect(sweep.breachedOrderIds).toContain(created.order.id);

    const after = await service.getOrder(tenantA, created.order.id);
    expect(after.order.tatBreachedAt).toBe(overdueNow);
    expect(after.order.slaStatus).toBe('breached');
  });

  function makeSyntheticAcm(manifestId = 'syn-thermo-openarray-cyp2c19-v1'): AssayCoverageManifest {
    const body = {
      schemaVersion: ACM_SCHEMA_VERSION,
      manifestId,
      vendor: 'thermo-fisher' as const,
      platform: 'taqman-openarray-quantstudio' as const,
      kitName: 'Synthetic TaqMan OpenArray CYP2C19 Panel',
      kitVersion: '1.0-synthetic',
      callerSoftware: { name: 'AlleleTyper', version: '1.0-synthetic' },
      referenceAssembly: 'GRCh38' as const,
      pharmVarVersion: '6.1.2',
      genes: [
        {
          gene: 'CYP2C19' as const,
          hgncId: 'HGNC:2621',
          coverageMode: 'targeted-snp-panel' as const,
          referenceCallSemantics: {
            defaultReferenceAllele: '*1',
            confirmedReferenceCriteria: 'targeted-panel-subset-only' as const,
            unassayedClassification: 'assumed-reference-not-assayed' as const,
          },
          interrogatedLoci: [
            {
              rsId: 'rs4244285',
              chrom: 'chr10',
              posGrch38: 94781859,
              ref: 'G',
              alt: ['A'],
              taqManAssayId: 'C__25986767_70',
              ampTier: 'Tier 1' as const,
              definingAlleles: ['*2'],
            },
          ],
          callableStarAlleles: ['*1', '*2', '*3', '*17'],
          untestedClinicallyActionableAlleles: [],
          residualFalseNegativeRisk: {
            modelVersion: 'syn-risk-2026.1',
            byBiogeographicalGroup: [{ group: 'Unknown/Not-Disclosed' as const, missedActionableAlleleFreqSum: 0.01, residualRiskBand: 'low' as const, topMissedAlleles: [] }],
          },
        },
      ],
    };
    return assayCoverageManifestSchema.parse({
      ...body,
      manifestSha256: computeAssayManifestSha256(body),
      signature: {
        signedBy: 'synthetic-reviewer@telesphoros.example',
        signedAt: '2026-12-08T00:00:00Z',
        algorithm: 'ed25519',
        sig: 'a'.repeat(128),
      },
    });
  }

  it('binds a verified AssayCoverageManifest into pgx-ingestion-1.1 and holds tampered or order-mismatched manifests', async () => {
    const { service, patient } = await setup();
    const acm = makeSyntheticAcm('syn-kit-a');

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-ACM-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-ACM',
      panelDisplay: 'Synthetic ACM PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'expedited-48h',
      consentRecordId: 'syn-consent-acm',
      assayManifestId: 'syn-kit-a',
    });

    // Tampered manifest -> held, order stays submitted
    const tamperedReceipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-ACM-001'), {
      assayManifest: { ...acm, kitVersion: '1.0-tampered' },
    });
    expect(tamperedReceipt.status).toBe('held');
    expect(tamperedReceipt.holdReasons.some((r) => r.code === 'assay-manifest-tampered')).toBe(true);
    expect((await service.getOrder(tenantA, created.order.id)).order.status).toBe('submitted');

    // Wrong manifestId vs order.assayManifestId -> held with assay-manifest-mismatch
    const wrongKitReceipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-ACM-001'), {
      assayManifest: makeSyntheticAcm('syn-kit-b'),
    });
    expect(wrongKitReceipt.status).toBe('held');
    expect(wrongKitReceipt.holdReasons.some((r) => r.code === 'assay-manifest-mismatch')).toBe(true);
    expect((await service.getOrder(tenantA, created.order.id)).order.status).toBe('submitted');

    // Valid matching manifest -> pgx-ingestion-1.1 ready and advances order to resulted
    const okReceipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-ACM-001'), {
      assayManifest: acm,
    });
    expect(okReceipt.status).toBe('ready');
    expect(okReceipt.canonicalResult.schemaVersion).toBe(PGX_INGESTION_V1_1_SCHEMA_VERSION);
    expect((await service.getOrder(tenantA, created.order.id)).order.status).toBe('resulted');
  });
});
