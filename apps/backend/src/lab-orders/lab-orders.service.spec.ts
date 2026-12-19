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
  type AssayCoverageManifest,
} from '@telesphoros/fhir-utils';
import { InMemoryPatientsRepository } from '../storage/patients.repository';
import { InMemoryReportsRepository } from '../storage/reports.repository';
import type { Env } from '../config/env';
import { PipelineSwitch } from '../lab-reports/pipeline-switch';
import { InMemoryObjectStorage } from '../object-storage/in-memory-object-storage';
import { ReportsService } from '../reports/reports.service';
import { InMemoryLabOrdersRepository } from './lab-orders.repository';
import type { LabOrderRecord } from './lab-orders.schemas';
import { LabOrdersService } from './lab-orders.service';
import { compareReportTimes } from './later-results';

const SYNTHETIC_PDF_B64 = Buffer.from('%PDF-1.4\n% SYNTHETIC\n%%EOF\n', 'utf8').toString('base64');

/** The one patient of these tests: orders are for it, and the synthetic results name it. */
const PATIENT_ID = crypto.randomUUID();

function makeFhirBundle(placerOrderNumber: string, status = 'final', subject: Record<string, unknown> = { reference: `Patient/${PATIENT_ID}` }) {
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
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENETIC_ANALYSIS_REPORT.code }] },
          subject,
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
          code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENOTYPE_DISPLAY.code }] },
          valueCodeableConcept: { text: '*1/*2' },
          component: [
            {
              code: { coding: [{ system: LOINC_SYSTEM, code: PGX_LOINC_CODES.GENE_STUDIED.code }] },
              valueCodeableConcept: { coding: [{ system: HGNC_SYSTEM, code: 'HGNC:2621', display: 'CYP2C19' }] },
            },
          ],
        },
      },
    ],
  };
}

function makeHl7Oru(placerOrderNumber: string, patientId = PATIENT_ID) {
  return [
    'MSH|^~\\&|SYN_LAB|SYN_FAC|TELESPHOROS|tenant-a|20261201143000||ORU^R01^ORU_R01|CTRL-1|T|2.5.1',
    `PID|1||${patientId}^^^TELESPHOROS||SYNTHETIC^PATIENT`,
    `OBR|1|${placerOrderNumber}|FILL-HL7-1|51969-4^Genetic analysis report^LN|||20261201100000|||||||||||||||20261201143000|||F`,
    'NTE|1|L|SYNTHETIC ONLY. GRCh38 PharmVar v6.1.',
    'OBX|1|CWE|48018-6^Gene Studied^LN|1|HGNC:2625^CYP2D6^HGNC||||||F',
    'OBX|2|ST|84413-4^Genotype display name^LN|1|*1/*2x2||||||F',
    'OBX|3|NM|82155-3^Genomic structural variant copy number^LN|1|3||||||F',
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
    const patient = { id: PATIENT_ID, tenantId: tenantA, label: 'SYN-PAT-001', createdBy: actor, createdAt: now, updatedAt: now };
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

  describe('the patient of a result', () => {
    async function orderFor(orderNumber: string) {
      const context = await setup();
      const { order } = await context.service.createOrder(tenantA, actor, {
        patientId: context.patient.id,
        orderNumber,
        channel: 'fhir-r4',
        orderingOrganization: 'Synthetic Clinic',
        panelCode: 'TEL-PGX-1',
        panelDisplay: 'Synthetic PGx Panel',
        targetGenes: ['CYP2C19'],
        specimenType: 'buccal-swab',
        priority: 'routine',
        tatTier: 'standard-5d',
        consentRecordId: 'syn-consent-patient',
      });
      return { ...context, order };
    }
    const OTHER_ID = crypto.randomUUID();

    it.each([
      ['FHIR', (service: LabOrdersService) => service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PAT-1', 'final', { reference: `Patient/${OTHER_ID}` }))],
      ['FHIR, held for its status too', (service: LabOrdersService) => service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PAT-1', 'preliminary', { reference: OTHER_ID }))],
      ['HL7 v2', (service: LabOrdersService) => service.ingestHl7(tenantA, actor, makeHl7Oru('ORD-PAT-1', OTHER_ID))],
      [
        'FHIR with an assay manifest',
        (service: LabOrdersService) => service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PAT-1', 'final', { reference: OTHER_ID }), { assayManifest: makeSyntheticAcm() }),
      ],
      ['an id that only ends like the order patient', (service: LabOrdersService) => service.ingestHl7(tenantA, actor, makeHl7Oru('ORD-PAT-1', `9${PATIENT_ID}`))],
    ])('holds a result for another patient (%s) and stores nothing of it', async (_name, ingest) => {
      const { service, reports, patient, order } = await orderFor('ORD-PAT-1');
      const receipt = await ingest(service);
      expect(receipt.status).toBe('held');
      expect(receipt.holdReasons.map(({ code, path }) => [code, path])).toEqual([['malformed-payload', 'patientReference']]);
      expect(receipt.canonicalResult).toMatchObject({ status: 'held', patientReference: null, findings: [], auditAttachments: [], assay: { provided: false, limitations: [] } });
      expect(receipt.auditAttachments).toEqual([]);
      expect(JSON.stringify(receipt)).not.toContain(OTHER_ID);

      const fetched = await service.getOrder(tenantA, order.id);
      expect(fetched.order).toMatchObject({ status: 'submitted', linkedReportId: null });
      expect(fetched.receipts).toHaveLength(1);
      expect(await reports.countByPatient(tenantA, patient.id)).toBe(0);
    });

    it.each([
      ['4000 characters is stored whole', 4000, 'ready', 1],
      ['more is held on its order, with the reason', 4001, 'held', 0],
    ] as const)('a laboratory note of %s', async (_name, length, status, findings) => {
      const { service, order } = await orderFor('ORD-NOTE-1');
      const receipt = await service.ingestHl7(tenantA, actor, makeHl7Oru('ORD-NOTE-1').replace('SYNTHETIC ONLY. GRCh38 PharmVar v6.1.', 'x'.repeat(length)));
      expect([receipt.orderId, receipt.status, receipt.canonicalResult.findings.length]).toEqual([order.id, status, findings]);
      expect(receipt.holdReasons.map(({ path }) => path)).toEqual(status === 'held' ? ['assay.limitations.0'] : []);
    });

    it.each([
      ['a relative reference', { reference: `Patient/${PATIENT_ID}` }],
      ['a full URL', { reference: `https://lab.example/fhir/Patient/${PATIENT_ID}` }],
      ['a UUID URN', { reference: `urn:uuid:${PATIENT_ID}` }],
      ['the identifier sent in the order', { identifier: { value: PATIENT_ID } }],
      ['the id in capitals', { identifier: { value: PATIENT_ID.toUpperCase() } }],
    ])('accepts the patient of the order named by %s', async (_name, subject) => {
      const { service } = await orderFor('ORD-PAT-2');
      expect((await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-PAT-2', 'final', subject))).status).toBe('ready');
    });
  });

  describe('a result for an order that already has one', () => {
    const DAY_1 = '2026-12-01T14:30:00Z';
    const DAY_2 = '2026-12-02T14:30:00Z';
    const changed = /already has a different result/;
    const older = /issued before/;

    function report(status: string, issued: string, call = '*1/*2', extra: { note?: string; id?: string } = {}) {
      const bundle = makeFhirBundle('ORD-LATER', status);
      const [dr, obs] = bundle.entry.map((entry) => entry.resource as unknown as Record<string, unknown>);
      dr!.issued = issued;
      if (extra.id) dr!.id = extra.id;
      if (extra.note) dr!.note = [{ text: extra.note }];
      obs!.valueCodeableConcept = { text: call };
      return bundle;
    }
    async function ordered() {
      const context = await setup();
      const { order } = await context.service.createOrder(tenantA, actor, {
        patientId: context.patient.id,
        orderNumber: 'ORD-LATER',
        channel: 'fhir-r4',
        orderingOrganization: 'Synthetic Clinic',
        panelCode: 'TEL-PGX-1',
        panelDisplay: 'Synthetic PGx Panel',
        targetGenes: ['CYP2C19'],
        specimenType: 'buccal-swab',
        priority: 'stat',
        tatTier: 'rapid-24h',
        consentRecordId: 'syn-consent-later',
      });
      const change = (over: Partial<LabOrderRecord>) => void Object.assign(context.repo['orders'].get(order.id)!, over);
      const send = (payload: Record<string, unknown>) => context.service.ingestFhir(tenantA, actor, payload);
      const read = () => context.service.getOrder(tenantA, order.id);
      return { ...context, order, change, send, read };
    }

    it.each([
      ['a different final result', report('final', DAY_1), report('final', DAY_2, '*2/*2'), changed],
      ['a final result whose limits differ', report('final', DAY_1), report('final', DAY_2, '*1/*2', { note: 'SYNTHETIC ONLY. GRCh38 PharmVar v6.1. *3 not tested.' }), changed],
      ['the first result, after its correction', report('corrected', DAY_2, '*2/*2'), report('final', DAY_1), changed],
      ['an older correction', report('corrected', DAY_2, '*2/*2'), report('corrected', DAY_1, '*1/*3'), older],
      ['a second, different correction of the same time', report('amended', DAY_2, '*2/*2'), report('corrected', DAY_2, '*1/*3'), /same report time/],
      ['a correction whose time has another form', report('final', DAY_1), report('corrected', '2026-12-02', '*2/*2'), /differ in form/],
    ])('holds %s', async (_name, first, second, message) => {
      const { send, read } = await ordered();
      expect((await send(first)).status).toBe('ready');
      const before = (await read()).order;
      const receipt = await send(second);
      expect(receipt.status).toBe('held');
      expect(receipt.holdReasons).toEqual([{ code: 'unsupported-report-status', message: expect.stringMatching(message), path: expect.any(String) }]);
      expect(receipt.canonicalResult.status).toBe('held');
      const after = await read();
      expect(after.order).toEqual({ ...before, elapsedHours: after.order.elapsedHours, slaRemainingHours: after.order.slaRemainingHours });
      expect(after.receipts).toHaveLength(2);
      // Sent again, it is the same held message and not a third one.
      expect((await send(second)).id).toBe(receipt.id);
      expect((await read()).receipts).toHaveLength(2);
    });

    it.each([
      ['a newer correction', report('corrected', DAY_2, '*2/*2')],
      ['a newer amendment', report('amended', DAY_2, '*2/*2')],
      ['a correction that keeps the time of the first report', report('corrected', DAY_1, '*2/*2')],
      ['the same result in a new message', report('final', DAY_2, '*1/*2', { id: 'syn-dr-2' })],
    ])('accepts %s, and keeps the time of the first result', async (_name, second) => {
      const { send, read, reports, patient } = await ordered();
      await send(report('final', DAY_1));
      const { order } = await read();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect((await send(second)).status).toBe('ready');
      const after = await read();
      expect(after.receipts).toHaveLength(2);
      expect(after.order).toMatchObject({ status: 'resulted', resultedAt: order.resultedAt, linkedReportId: order.linkedReportId });
      expect(await reports.countByPatient(tenantA, patient.id)).toBe(1);
    });

    it('compares a later result with the newest one, not with the one received last', async () => {
      const { send } = await ordered();
      await send(report('final', DAY_1));
      await send(report('corrected', DAY_2, '*2/*2'));
      // The newest result again, under an older time: the same content, so it is accepted, but it is not what the order stands on.
      expect((await send(report('corrected', DAY_1, '*2/*2'))).status).toBe('ready');
      expect((await send(report('corrected', '2026-12-01T20:00:00Z', '*1/*3'))).holdReasons[0]?.message).toMatch(older);
    });

    it('gives an identical resend its original receipt, also after a correction', async () => {
      const { repo, send, read } = await ordered();
      const first = await send(report('final', DAY_1));
      await send(report('corrected', DAY_2, '*2/*2'));
      const before = await read();
      const mark = jest.spyOn(repo, 'markOrderResulted');
      expect(await send(report('final', DAY_1))).toEqual(first);
      expect((await read()).receipts).toEqual(before.receipts);
      expect(mark).not.toHaveBeenCalled();
    });

    it('accepts a first result again when an assay manifest is added to it', async () => {
      const { service, send } = await ordered();
      const first = await send(report('final', DAY_1));
      const bound = await service.ingestFhir(tenantA, actor, report('final', DAY_1), { assayManifest: makeSyntheticAcm() });
      expect(bound.status).toBe('ready');
      expect(bound.id).not.toBe(first.id);
    });

    it.each(['cancelled', 'failed'] as const)('holds a result for an order that is %s, and leaves it so', async (status) => {
      const { change, send, read, reports, patient } = await ordered();
      change({ status });
      const receipt = await send(report('final', DAY_1));
      expect(receipt.holdReasons).toEqual([{ code: 'unsupported-report-status', message: `The order is ${status}. It takes no result.`, path: 'order.status' }]);
      expect((await read()).order).toMatchObject({ status, resultedAt: null, linkedReportId: null });
      expect(await reports.countByPatient(tenantA, patient.id)).toBe(0);
    });

    it('does not reopen a cancelled order when its first result is sent again', async () => {
      const { change, send, read } = await ordered();
      const first = await send(report('final', DAY_1));
      change({ status: 'cancelled' });
      expect((await send(report('final', DAY_1))).id).toBe(first.id);
      expect((await read()).order.status).toBe('cancelled');
    });

    it('completes the order on a resend when the first attempt stopped after its receipt', async () => {
      const { repo, send, read } = await ordered();
      const mark = jest.spyOn(repo, 'markOrderResulted').mockRejectedValueOnce(new Error('database went away'));
      await expect(send(report('final', DAY_1))).rejects.toThrow('database went away');
      expect((await read()).order.status).toBe('submitted');
      const receipt = await send(report('final', DAY_1));
      const { order, receipts } = await read();
      expect(receipts).toHaveLength(1);
      expect(order).toMatchObject({ status: 'resulted', resultedAt: receipt.receivedAt });
      expect(order.linkedReportId).not.toBeNull();
      expect(mark).toHaveBeenCalledTimes(2);
    });

    it('keeps a late result late', async () => {
      const { change, send, read } = await ordered();
      change({ submittedAt: new Date(Date.now() - 30 * 3_600_000).toISOString() });
      expect((await read()).order.slaStatus).toBe('breached');
      await send(report('final', DAY_1));
      expect((await read()).order).toMatchObject({ status: 'resulted', slaStatus: 'breached', tatBreachedAt: null });
    });

    it.each([
      ['2026-12-01T14:30:00Z', '2026-12-01T10:30:00-05:00', -1],
      ['20261201143000', '20261201143001', -1],
      ['202612011430', '20261201143000', 0],
      ['20261201143000-0500', '2026-12-01T19:30:00Z', 0],
      ['20261201143000.1234+0000', '2026-12-01T14:29:00Z', 1],
      ['20261202', '2026-12-01', 1],
      ['20261201143000', '2026-12-01T14:30:00Z', null],
      ['2026-12-01', '2026-12-01T14:30:00Z', null],
      ['yesterday', '2026-12-01T14:30:00Z', null],
      ['20261399', '20261201', null],
      [null, '20261201', null],
    ])('puts the report times %s and %s in order', (a, b, expected) => {
      const [forward, back] = [compareReportTimes(a, b), compareReportTimes(b, a)];
      expect(forward === null ? null : Math.sign(forward)).toBe(expected);
      expect(back === null ? null : Math.sign(back) + 0).toBe(expected === null ? null : 0 - expected);
    });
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

  it('creates no linked report for a held receipt', async () => {
    const { service, patient, reports } = await setup();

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
      consentRecordId: 'syn-consent-hold',
    });

    const receipt = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-HOLD-001', 'preliminary'));
    expect(receipt.status).toBe('held');
    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.order.linkedReportId).toBeNull();
    expect(await reports.countByPatient(tenantA, patient.id)).toBe(0);
  });

  it('replays a duplicate ready ingest onto the same linked report, with no duplicate report', async () => {
    const { service, patient, reports } = await setup();

    const created = await service.createOrder(tenantA, actor, {
      patientId: patient.id,
      orderNumber: 'ORD-DUP-001',
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'TEL-PGX-1',
      panelDisplay: 'Synthetic PGx Panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'buccal-swab',
      priority: 'urgent',
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent-dup',
    });

    const first = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-DUP-001'));
    const second = await service.ingestFhir(tenantA, actor, makeFhirBundle('ORD-DUP-001'));
    // The same file, received twice, is one result: the resend gets the receipt of the first.
    expect(second).toEqual(first);
    const fetched = await service.getOrder(tenantA, created.order.id);
    expect(fetched.receipts).toHaveLength(1);
    expect(await reports.countByPatient(tenantA, patient.id)).toBe(1);
    // The shell holds no file: the canonical JSON lives in the receipts, not on the report row.
    const storedReport = await reports.findById(tenantA, fetched.order.linkedReportId!);
    expect(storedReport?.storageKey).toBeFalsy();
    expect(storedReport?.sha256).toBeFalsy();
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
