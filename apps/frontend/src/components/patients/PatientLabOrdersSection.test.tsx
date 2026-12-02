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

it('withholds order creation when identity is unknown (canWrite=false) while keeping orders readable', async () => {
  auth.apiFetch.mockResolvedValue(json({ data: [existingOrder] }));
  render(<PatientLabOrdersSection patientId={PATIENT} canWrite={false} />);
  expect(await screen.findByText('ORD-SYN-1001')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New PGx lab order' })).not.toBeInTheDocument();
});
