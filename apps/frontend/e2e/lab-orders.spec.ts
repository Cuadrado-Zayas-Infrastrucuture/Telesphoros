import { expect, test, type Page, type Route } from '@playwright/test';
import { axeViolations, openWorkspaceNavigation, signInWithPatient } from './helpers';

// Spec 066 S1: the lab orders page in a real browser. The order goes in and comes back through the real API; the groups a new order cannot be in
// yet (late, failed, draft) come from a fixture. Synthetic data only.

type Fixture = Awaited<ReturnType<typeof signInWithPatient>>;

const fulfil = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': route.request().headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', vary: 'Origin' },
    body: JSON.stringify(body),
  });

const order = (patientId: string, index: number, over: Record<string, unknown> = {}) => ({
  id: `77777777-7777-4777-8777-77777777777${index}`,
  tenantId: 'tenant-1',
  patientId,
  createdBy: 'person-1',
  orderNumber: `ORD-SYN-${index}`,
  fillerOrderNumber: null,
  channel: 'fhir-r4',
  status: 'submitted',
  panelCode: 'SYN-PANEL',
  panelDisplay: 'Synthetic panel',
  targetGenes: ['CYP2C19'],
  specimenType: 'saliva',
  priority: 'routine',
  tatTier: 'rapid-24h',
  consentRecordId: 'syn-consent',
  assayManifestId: null,
  outboundPayloadSha256: 'a'.repeat(64),
  linkedReportId: null,
  tatBreachedAt: null,
  submittedAt: '2026-11-01T00:00:00.000Z',
  resultedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  slaTargetHours: 24,
  elapsedHours: 6,
  slaRemainingHours: 18,
  slaStatus: 'on-track',
  synthetic: true,
  clinicalUse: 'not-approved',
  actionable: false,
  ...over,
});

const everyGroup = (patientId: string) => ({
  data: [
    order(patientId, 1, { status: 'failed', slaStatus: 'closed' }),
    order(patientId, 2, { status: 'in-progress', slaStatus: 'breached', elapsedHours: 30, slaRemainingHours: -6 }),
    order(patientId, 3),
    order(patientId, 4, { status: 'draft', submittedAt: null }),
  ],
  meta: { total: 4, limit: 20, offset: 0, counts: { attention: 1, lateOrAtRisk: 1, onTrack: 1, notSubmitted: 1 } },
});

/** Opens the page from the menu: a reload would lose the in-memory session. */
async function openLabOrders(page: Page) {
  await openWorkspaceNavigation(page);
  await page.getByRole('navigation', { name: 'Primary', exact: true }).getByRole('link', { name: 'Lab orders', exact: true }).click();
  await expect(page).toHaveURL(/\/lab-orders$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Lab orders' })).toBeVisible();
}

async function openWithEveryGroup(page: Page, colorScheme: 'light' | 'dark'): Promise<Fixture> {
  await page.emulateMedia({ colorScheme });
  const patient = await signInWithPatient(page);
  await page.route(
    (url) => url.pathname === '/api/v1/lab-orders',
    (route) => fulfil(route, 200, everyGroup(patient.id)),
  );
  await openLabOrders(page);
  await expect(page.getByRole('button', { name: /ORD-SYN-2/ })).toBeVisible();
  return patient;
}

test('an order made through the API is on the page and on Home, and Ordered by you keeps it', async ({ page }) => {
  const patient = await signInWithPatient(page);
  const orderNumber = `ORD-${crypto.randomUUID().slice(0, 8)}`;
  const created = await page.request.post(`${patient.api}/api/v1/lab-orders`, {
    headers: patient.headers,
    data: {
      patientId: patient.id,
      orderNumber,
      channel: 'fhir-r4',
      orderingOrganization: 'Synthetic Clinic',
      panelCode: 'SYN-PANEL',
      panelDisplay: 'Synthetic panel',
      targetGenes: ['CYP2C19'],
      specimenType: 'saliva',
      // The shortest target comes first among the orders on track, so earlier runs' orders do not push it off the first page.
      tatTier: 'rapid-24h',
      consentRecordId: 'syn-consent',
    },
  });
  expect(created.status()).toBe(201);
  await openLabOrders(page);
  const row = page.getByRole('button', { name: new RegExp(orderNumber) });
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: 'Ordered by you' }).click();
  await expect(page.getByRole('button', { name: 'Ordered by you' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toBeVisible();
  await row.click();
  await page.getByRole('region', { name: 'Lab order' }).getByRole('link', { name: 'Open patient' }).click();
  await expect(page).toHaveURL(new RegExp(`/patients/${patient.id}#patient-lab-orders-heading$`));
  await openWorkspaceNavigation(page);
  await page.getByRole('navigation', { name: 'Primary', exact: true }).getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Lab orders', exact: true }).getByRole('link', { name: /^ORD-/ }).first()).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`reads at this width in the ${colorScheme} theme: every group, no sideways scroll, 44 px targets, no WCAG A/AA violation`, async ({ page }, info) => {
    const patient = await openWithEveryGroup(page, colorScheme);
    for (const name of ['Needs attention (1)', 'Late or at risk (1)', 'On track (1)', 'Not submitted (1)'])
      await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const small = await page.getByRole('main').evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>('a, button')]
          .map((el) => ({ el, rect: el.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0 && rect.height > 0 && rect.height < 43.5)
          .map(({ el, rect }) => `${(el.textContent ?? '').trim().slice(0, 30)} ${Math.round(rect.height)}px`),
      );
      expect(small).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);
    };
    await check();
    await page.screenshot({ path: `test-results/lab-orders/list-${colorScheme}-${info.project.name}.png`, fullPage: true });
    await page.getByRole('button', { name: /ORD-SYN-2/ }).click();
    await expect(page.getByRole('region', { name: 'Lab order' }).getByRole('heading', { name: patient.label })).toBeVisible();
    await check();
    await page.screenshot({ path: `test-results/lab-orders/order-${colorScheme}-${info.project.name}.png`, fullPage: true });
  });
}

test('by keyboard: Enter opens an order, and on a small screen focus goes to it and back to its row', async ({ page }) => {
  const patient = await openWithEveryGroup(page, 'light');
  const row = page.getByRole('button', { name: /ORD-SYN-3/ });
  await row.focus();
  await page.keyboard.press('Enter');
  const heading = page.getByRole('region', { name: 'Lab order' }).getByRole('heading', { name: patient.label });
  await expect(page.getByRole('region', { name: 'Lab order' }).getByText('ORD-SYN-3')).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await expect(row).toBeFocused();
    return;
  }
  await expect(heading).toBeFocused();
  await page.getByRole('button', { name: 'All lab orders' }).focus();
  await page.keyboard.press('Enter');
  await expect(row).toBeFocused();
});

test('the lab queue placeholder matches the empty result at the current viewport', async ({ page }) => {
  await signInWithPatient(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === '/api/v1/lab-orders' && url.searchParams.get('open') === 'true',
    async (route) => {
      await pending;
      await fulfil(route, 200, {
        data: [],
        meta: { total: 0, limit: 20, offset: 0, counts: { attention: 0, lateOrAtRisk: 0, onTrack: 0, notSubmitted: 0 } },
      });
    },
  );
  await openLabOrders(page);
  const placeholder = page.getByRole('status').filter({ hasText: 'Loading lab orders…' });
  const before = await placeholder.boundingBox().finally(release);
  const after = await page.getByText('No open lab orders.', { exact: true }).boundingBox();
  expect(before).not.toBeNull();
  expect(after).toEqual(before);
});
