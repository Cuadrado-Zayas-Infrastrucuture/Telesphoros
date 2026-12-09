import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { PatientLabOrdersSection } from './PatientLabOrdersSection';

const auth = vi.hoisted(() => ({ apiFetch: vi.fn(), roles: ['clinician'] as string[] }));
vi.mock('@/auth/AuthProvider', async (original) => ({ ...(await original<typeof import('@/auth/AuthProvider')>()), useAuth: () => auth }));

const PATIENT = '22222222-2222-4222-8222-222222222222';
const ORDER_ID = '33333333-3333-4333-8333-333333333333';

const existingOrder = {
  id: ORDER_ID,
  tenantId: 'syn-tenant',
  patientId: PATIENT,
  createdBy: 'syn-clinician',
  orderNumber: 'ORD-SYN-1001',
  fillerOrderNumber: null,
  channel: 'fhir-r4' as const,
  status: 'submitted' as const,
  panelCode: 'SYN-CARDIO-PGX',
  panelDisplay: 'Synthetic Cardiology PGx Panel',
  targetGenes: ['CYP2C19', 'SLCO1B1'],
  specimenType: 'buccal-swab' as const,
  priority: 'routine' as const,
  tatTier: 'expedited-48h' as const,
  consentRecordId: 'CONSENT-SYN-01',
  assayManifestId: null,
  outboundPayloadSha256: 'a'.repeat(64),
  submittedAt: '2026-12-01T10:00:00.000Z',
  resultedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  slaTargetHours: 48,
  elapsedHours: 12.5,
  synthetic: true as const,
  clinicalUse: 'not-approved' as const,
  actionable: false as const,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  auth.apiFetch.mockReset();
  auth.roles = ['clinician'];
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('lists existing PGx lab orders, creates a new order with preset genes, copies outbound payload, and passes wording & axe checks (Spec 058 Slice 1)', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  const postedBodies: unknown[] = [];
  let orders = [existingOrder];
  auth.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST' && path === '/api/v1/lab-orders') {
      const body = JSON.parse(String(init.body));
      postedBodies.push(body);
      const created = {
        ...existingOrder,
        id: '44444444-4444-4444-8444-444444444444',
        orderNumber: 'ORD-SYN-2002',
        channel: body.channel,
        panelCode: body.panelCode,
        panelDisplay: body.panelDisplay,
        targetGenes: body.targetGenes,
        outboundPayloadSha256: 'b'.repeat(64),
      };
      orders = [created, ...orders];
      return json(
        {
          order: created,
          outboundPayload: {
            channel: 'hl7-v2',
            sha256: 'b'.repeat(64),
            hl7Message: 'MSH|^~\\&|TELESPHOROS|SYN|LAB|SYN|20261201||OML^O21|ORD-SYN-2002|P|2.5.1',
          },
        },
        201,
      );
    }
    return json({ data: orders });
  });

  const { container } = render(<PatientLabOrdersSection patientId={PATIENT} canWrite />);
  const section = screen.getByRole('region', { name: 'PGx lab orders' });
  expect(await within(section).findByText('ORD-SYN-1001')).toBeInTheDocument();
  expect(within(section).getByText(/12\.5h \/ 48h SLA/)).toBeInTheDocument();
  expect(within(section).getByText('FHIR R4')).toBeInTheDocument();
  expect(within(section).getByText('Synthetic data only. Not approved for clinical use. No live external lab dispatch.')).toBeInTheDocument();

  // Open composer, apply preset, switch to HL7 v2, fill required fields, and submit.
  await userEvent.click(within(section).getByRole('button', { name: 'New PGx lab order' }));
  await userEvent.click(within(section).getByRole('button', { name: 'Cardiology / Antiplatelet' }));
  await userEvent.selectOptions(within(section).getByLabelText('Exchange channel'), 'hl7-v2');
  await userEvent.type(within(section).getByLabelText('Ordering organization'), 'Synthetic Heart Clinic');
  await userEvent.type(within(section).getByLabelText('Consent record ID'), 'CONSENT-SYN-99');
  await userEvent.click(within(section).getByRole('button', { name: 'Create synthetic lab order' }));

  expect(await within(section).findByText('ORD-SYN-2002')).toBeInTheDocument();
  expect(postedBodies).toHaveLength(1);
  expect(postedBodies[0]).toMatchObject({
    patientId: PATIENT,
    channel: 'hl7-v2',
    orderingOrganization: 'Synthetic Heart Clinic',
    consentRecordId: 'CONSENT-SYN-99',
    targetGenes: ['CYP2C19', 'CYP2C9', 'SLCO1B1', 'VKORC1'],
  });

  // Deterministic outbound payload preview & copy button.
  expect(within(section).getByText(/MSH\|.*OML\^O21/)).toBeInTheDocument();
  await userEvent.click(within(section).getByRole('button', { name: 'Copy outbound payload' }));
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText.mock.calls[0][0]).toContain('OML^O21');

  expect(document.body.textContent).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
  expect(await axe(container)).toHaveNoViolations();
});

it('withholds order creation and ingestion when identity is unknown (canWrite=false) while keeping orders readable', async () => {
  auth.apiFetch.mockResolvedValue(json({ data: [existingOrder] }));
  render(<PatientLabOrdersSection patientId={PATIENT} canWrite={false} />);
  expect(await screen.findByText('ORD-SYN-1001')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New PGx lab order' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ingest structured result' })).not.toBeInTheDocument();
});

it('ingests FHIR R4 (ready) and HL7 v2 (held) structured results fail-closed, inspects order receipts, and passes wording & axe checks (Spec 058 Slice 2)', async () => {
  const readyReceipt = {
    id: '55555555-5555-4555-8555-555555555551',
    tenantId: 'syn-tenant',
    orderId: ORDER_ID,
    createdBy: 'syn-clinician',
    channel: 'fhir-r4-genomics-3.0.0' as const,
    status: 'ready' as const,
    rawPayloadSha256: 'c'.repeat(64),
    rawPayloadBytes: 256,
    sourceReportId: 'DR-SYN-1',
    placerOrderNumber: 'ORD-SYN-1001',
    fillerOrderNumber: 'LAB-SYN-99',
    holdReasons: [],
    canonicalResult: {
      schemaVersion: 'pgx-ingestion-1.0',
      channel: 'fhir-r4-genomics-3.0.0',
      status: 'ready',
      holdReasons: [],
      synthetic: true,
      clinicalUse: 'not-approved',
      actionable: false,
      findings: [
        {
          findingId: 'F-1',
          gene: 'CYP2C19',
          hgncId: 'HGNC:2621',
          loincCode: '81263-6',
          status: 'final',
          analyticalState: 'resolved',
          reportedCall: { kind: 'diplotype', originalText: '*2/*2', value: '*2/*2', copyNumber: null },
          labPhenotype: 'Poor Metabolizer',
          labActivityScore: null,
          copyNumber: null,
          limitations: [],
          sourceObservationRef: 'Observation/obs-1',
        },
      ],
    },
    auditAttachments: [],
    receivedAt: '2026-12-02T01:00:00.000Z',
  };

  const heldReceipt = {
    ...readyReceipt,
    id: '55555555-5555-4555-8555-555555555552',
    channel: 'hl7-v2-oru-r01' as const,
    status: 'held' as const,
    rawPayloadSha256: 'd'.repeat(64),
    holdReasons: [{ code: 'UNKNOWN_GENE', message: 'Gene CYP99Z9 is not on the PGx allowlist.', path: 'OBX[1].3' }],
    canonicalResult: {
      ...readyReceipt.canonicalResult,
      channel: 'hl7-v2-oru-r01',
      status: 'held',
      holdReasons: [{ code: 'UNKNOWN_GENE', message: 'Gene CYP99Z9 is not on the PGx allowlist.', path: 'OBX[1].3' }],
      findings: [],
    },
  };

  let currentOrders: Array<Omit<typeof existingOrder, 'status'> & { status: 'submitted' | 'resulted' }> = [existingOrder];
  auth.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST' && path === '/api/v1/lab-orders/ingest/fhir') {
      currentOrders = [{ ...existingOrder, status: 'resulted' }];
      return json(readyReceipt, 201);
    }
    if (init?.method === 'POST' && path === '/api/v1/lab-orders/ingest/hl7') {
      return json(heldReceipt, 201);
    }
    if (path === `/api/v1/lab-orders/${ORDER_ID}`) {
      return json({ order: currentOrders[0], receipts: [readyReceipt, heldReceipt] });
    }
    return json({ data: currentOrders });
  });

  const { container } = render(<PatientLabOrdersSection patientId={PATIENT} canWrite />);
  const section = screen.getByRole('region', { name: 'PGx lab orders' });
  expect(await within(section).findByText('ORD-SYN-1001')).toBeInTheDocument();

  // Open ingestion workbench and submit FHIR R4 JSON -> Ready receipt + order advances to Resulted.
  await userEvent.click(within(section).getByRole('button', { name: 'Ingest structured result' }));
  await userEvent.type(within(section).getByLabelText('Structured laboratory payload'), '{{"resourceType":"DiagnosticReport"}}');
  await userEvent.click(within(section).getByRole('button', { name: 'Ingest synthetic result' }));

  expect(await within(section).findByText('Ready')).toBeInTheDocument();
  expect(within(section).getByText('*2/*2')).toBeInTheDocument();
  expect(within(section).getByText('Poor Metabolizer')).toBeInTheDocument();
  expect(await within(section).findByText('Resulted')).toBeInTheDocument();

  // Switch to HL7 v2 ORU^R01 and submit -> Held receipt shows verbatim holdReasons.
  await userEvent.selectOptions(within(section).getByLabelText('Ingestion format'), 'hl7-v2');
  const textarea = within(section).getByLabelText('Structured laboratory payload');
  await userEvent.clear(textarea);
  await userEvent.type(textarea, 'MSH|^~\\&|LAB|SYN|TELESPHOROS|SYN|20261202||ORU^R01|1|P|2.5.1');
  await userEvent.click(within(section).getByRole('button', { name: 'Ingest synthetic result' }));

  expect(await within(section).findByText('Held')).toBeInTheDocument();
  expect(within(section).getByText(/UNKNOWN_GENE/)).toBeInTheDocument();
  expect(within(section).getByText(/Gene CYP99Z9 is not on the PGx allowlist\./)).toBeInTheDocument();

  // Expand receipts on order row via GET /api/v1/lab-orders/:id.
  await userEvent.click(within(section).getByRole('button', { name: 'Inspect receipts' }));
  expect(await within(section).findByText(/2 ingestion receipts recorded/)).toBeInTheDocument();

  expect(document.body.textContent).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
  expect(await axe(container)).toHaveNoViolations();
});

it('renders ACM v1.0 manifest provenance, referenceCertainty, CYP2D6 hybrid degradation, and residualRisk badges with zero WCAG violations', async () => {
  const { IngestionReceiptCard } = await import('@/components/patients/IngestionReceiptCard');
  const receipt = {
    id: '44444444-4444-4444-8444-444444444444',
    tenantId: 'syn-tenant',
    orderId: '55555555-5555-4555-8555-555555555555',
    createdBy: 'clinician-1',
    channel: 'fhir-r4-genomics-3.0.0' as const,
    status: 'ready' as const,
    rawPayloadSha256: 'a'.repeat(64),
    rawPayloadBytes: 2048,
    sourceReportId: 'SYN-RPT-ACM-1',
    placerOrderNumber: 'ORD-ACM-1',
    fillerOrderNumber: 'FILL-ACM-1',
    holdReasons: [],
    canonicalResult: {
      schemaVersion: 'pgx-ingestion-1.1',
      assay: {
        manifestId: 'syn-thermo-openarray-158-v2.1',
        manifestSha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
      },
      findings: [
        {
          findingId: 'f-cyp2c9',
          gene: 'CYP2C9',
          hgncId: 'HGNC:2623',
          status: 'final',
          analyticalState: 'resolved',
          reportedCall: { kind: 'diplotype', originalText: 'CYP2C9 *1/*1', value: '*1/*1' },
          labPhenotype: 'Normal Metabolizer',
          referenceCertainty: 'assumed-reference-not-assayed' as const,
          residualRisk: {
            group: 'Sub-Saharan African',
            missedActionableAlleleFreqSum: 0.11,
            residualRiskBand: 'elevated' as const,
            topMissedAlleles: ['*8', '*11'],
          },
        },
        {
          findingId: 'f-cyp2d6',
          gene: 'CYP2D6',
          hgncId: 'HGNC:2625',
          status: 'final',
          analyticalState: 'ambiguous',
          reportedCall: { kind: 'unresolved', originalText: 'CYP2D6 *1x2/*4 vs *1/*4x2' },
          referenceCertainty: 'confirmed-variant-unphased-cnv' as const,
          hybridDetectionDegraded: true,
        },
      ],
    },
    auditAttachments: [],
    receivedAt: '2026-12-08T12:00:00Z',
  };

  const { container } = render(<IngestionReceiptCard receipt={receipt} />);
  expect(container.textContent).toContain('Assay manifest: syn-thermo-openarray-158-v2.1 (9f86d081884c…)');
  expect(container.textContent).toContain('Assumed reference (*1 — not assayed)');
  expect(container.textContent).toContain('Residual false-negative risk: elevated (Sub-Saharan African; Untested alleles: *8, *11)');
  expect(container.textContent).toContain('Unphased CNV candidate set');
  expect(container.textContent).toContain('CYP2D6 structural hybrid detection degraded (incomplete CNV probes)');
  expect(container.textContent).not.toMatch(/\b(safe|all clear|no interaction|not affected|normal response|ok|preferred|best)\b/i);
  expect(await axe(container)).toHaveNoViolations();
});
