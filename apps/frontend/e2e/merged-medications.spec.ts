import { expect, test, type Page } from '@playwright/test';
import { axeViolations, signInAs } from './helpers';

// Real shell and sign-in with synthetic responses for the PostgreSQL-only chart workflow.
async function openIntake(page: Page, mixed = false, loading?: { identity: Promise<void>; orders: Promise<void> }) {
  const original = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const kept = '1a8fad5b-d9cb-469f-a165-70867728950f';
  const linkId = crypto.randomUUID(),
    mergeDecisionId = crypto.randomUUID();
  const createdAt = '2026-12-01T12:00:00.000Z';
  const version = { version: 1, createdBy: 'synthetic', createdAt, sex: null, ethnicity: null, birthYear: 1962 };
  const list = { version: 'b'.repeat(64), rxnormRelease: '2026-01', cpicRelease: '2025-10', attribution: 'Synthetic', currencyNotice: 'Synthetic', accessedAt: createdAt };
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: crypto.randomUUID(),
    entryId: crypto.randomUUID(),
    patientId: original,
    version: 1,
    current: true,
    rxcui: ['32968', '36567', '6809'][i] ?? String(70000 + i),
    name: ['Clopidogrel', 'Simvastatin', 'Metformin'][i] ?? `Synthetic medication ${i + 1}`,
    status: i === 2 ? 'stopped' : 'active',
    listVersion: list.version,
    source: 'patient-reported',
    startMonth: null,
    stopMonth: null,
    createdAt,
    createdBy: 'synthetic',
  }));
  const confirmations: unknown[] = [];
  const imports: { orders: { rxcui: string }[] }[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1'.length);
    const serve = (json: unknown) => route.fulfill({ json, headers: { 'access-control-allow-origin': 'http://127.0.0.1:4173', 'access-control-allow-credentials': 'true' } });
    if (route.request().method() === 'OPTIONS') return route.continue();
    if (path === '/ehr-intake/lookup') {
      await loading?.identity;
      return serve({ patientId: original, mergedInto: kept, linkId, mergeDecisionId });
    }
    if (path === '/ehr-intake/confirm') {
      confirmations.push(route.request().postDataJSON().target);
      return serve({ patientId: kept, linkId: crypto.randomUUID(), version: 1 });
    }
    if (path === '/ehr-intake/import') {
      imports.push(route.request().postDataJSON());
      return serve({ added: 1, replayed: false });
    }
    if (path === `/patients/${kept}/medications/drugs/36567`) return serve({ list, item: { rxcui: '36567', name: 'Simvastatin', displayName: 'Simvastatin', tty: 'IN' } });
    for (const id of [original, kept]) {
      if (path === `/patients/${id}`) return serve({ id, label: id === kept ? 'SYN-777' : 'SYN-004', createdAt, updatedAt: createdAt, mergedInto: id === kept ? null : kept });
      if (path === `/patients/${id}/demographics`)
        return serve({ ...version, patientId: id, versions: [version], current: true, givenName: 'Elena', familyName: 'Rivera', dateOfBirth: '1962-05-08', ageYears: 64 });
    }
    if (path === `/patients/${kept}/medications`)
      return serve({ items: url.searchParams.get('scope') === 'group' ? (mixed ? rows.filter((row) => row.rxcui !== '36567') : rows) : [] });
    if (path === `/patients/${kept}/medications/drugs`) {
      await loading?.orders;
      return serve({ list });
    }
    if (path === `/patients/${kept}/genomic-profile`)
      return serve({ patientId: kept, clinicalUse: 'not-approved', capped: false, genes: [], awaitingLinkReview: [], medications: [], check: null });
    if (path.endsWith('/followups')) return serve({ currentActor: 'synthetic', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    return route.continue();
  });
  await signInAs(page, 'alice', '/patients/new?source=ehr');
  await page.getByRole('button', { name: 'Use sample record' }).click();
  return { original, kept, linkId, mergeDecisionId, confirmations, imports };
}

test('review a merged EHR link and open the read-only medications before editing anything', async ({ page }, info) => {
  const { original, kept, linkId, mergeDecisionId, confirmations, imports } = await openIntake(page);
  const submit = page.getByRole('button', { name: 'Replace link and review medications' });
  await expect(submit).toBeDisabled();
  expect(confirmations).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('identity.png'), fullPage: true });
  const confirm = page.getByRole('checkbox', { name: /I verified both charts/ });
  await confirm.focus();
  await confirm.press('Space');
  await page.keyboard.press('Tab');
  await expect(submit).toBeFocused();
  await submit.press('Enter');
  await expect(page.getByText('Stopped in chart')).toBeVisible();
  await expect(page.getByText('Already in chart')).toHaveCount(2);
  expect(confirmations).toEqual([{ patientId: kept, version: 1, replace: { patientId: original, version: 1, linkId, mergeDecisionId } }]);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('link', { name: 'Open patient chart' }).click();
  const panel = page.getByRole('region', { name: 'Medications from merged charts' });
  await expect(panel.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'No active medications are recorded on this chart.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Review medications on this chart.' })).toHaveAttribute('href', `/patients/${kept}#medications-heading`);
  await page.screenshot({ path: info.outputPath('merged.png') });
  await panel.getByRole('button', { name: 'Show all 20 medications' }).press('Enter');
  await expect(panel.getByRole('listitem')).toHaveCount(20);
  await expect(panel.getByRole('link').first()).toHaveAttribute('href', `/patients/${original}#medications-heading`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(imports).toHaveLength(0);
});

test('separate excluded orders and submit only confirmed current use', async ({ page }, info) => {
  const { imports } = await openIntake(page, true);
  await page.getByRole('checkbox', { name: /I verified both charts/ }).check();
  await page.getByRole('button', { name: 'Replace link and review medications' }).click();
  const choice = page.getByRole('checkbox', { name: 'Taking Simvastatin' });
  await expect(choice).not.toBeChecked();
  const submit = page.getByRole('button', { name: /Add selected/ });
  await expect(submit).toBeDisabled();
  await page.screenshot({ path: info.outputPath('orders.png') });
  const excluded = page.getByRole('list', { name: 'Excluded from import' });
  await expect(excluded.getByRole('listitem')).toHaveCount(4);
  await expect(excluded.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Confirm current use' }).getByRole('checkbox')).toHaveCount(1);
  await choice.press('Space');
  await expect(submit).toBeEnabled();
  expect(imports).toHaveLength(0);
  expect(await axeViolations(page)).toEqual([]);
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  expect(imports).toHaveLength(1);
  expect(imports[0]!.orders.map((order) => order.rxcui)).toEqual(['36567']);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByText('Added', { exact: true })).toBeVisible();
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`intake keeps identity and selection unavailable during reads with motion ${reducedMotion}`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion });
    let showIdentity!: () => void, showOrders!: () => void;
    const identity = new Promise<void>((resolve) => {
      showIdentity = resolve;
    });
    const orders = new Promise<void>((resolve) => {
      showOrders = resolve;
    });
    const { confirmations, imports } = await openIntake(page, true, { identity, orders });
    const skeleton = page.locator('main [data-slot="skeleton"]').first();
    const pending = async (label: string) => {
      await expect(page.getByRole('status').filter({ hasText: label })).toHaveCount(1);
      await expect(skeleton).toHaveCSS('opacity', '1');
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      expect(await skeleton.evaluate((node) => getComputedStyle(node, '::after').display === 'none')).toBe(reducedMotion === 'reduce');
    };
    try {
      await pending('Checking for a saved EHR link');
      await expect(page.getByRole('heading', { name: 'Confirm identity' })).toBeFocused();
      await page.screenshot({ path: info.outputPath('identity-loading.png') });
      expect(confirmations).toHaveLength(0);
      showIdentity();
      const confirm = page.getByRole('checkbox', { name: /I verified both charts/ });
      await confirm.check();
      await expect(skeleton).toHaveCount(0);
      await page.getByRole('button', { name: 'Replace link and review medications' }).click();
      await pending('Comparing orders with the chart');
      await expect(page.getByRole('heading', { name: 'Review medications' })).toBeFocused();
      await page.screenshot({ path: info.outputPath('medication-loading.png') });
      showOrders();
      const choice = page.getByRole('checkbox', { name: 'Taking Simvastatin' });
      await expect(choice).toBeVisible();
      await expect(skeleton).toHaveCount(0);
      const label = choice.locator('..');
      expect(await label.evaluate((node) => getComputedStyle(node).transitionProperty.includes('background-color'))).toBe(reducedMotion === 'no-preference');
      await choice.press('Space');
      await expect(choice).toBeFocused();
      await expect(choice).toBeChecked();
      expect(imports).toHaveLength(0);
    } finally {
      showIdentity();
      showOrders();
    }
  });
}
