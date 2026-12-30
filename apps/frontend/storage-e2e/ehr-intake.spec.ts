import { expect, test } from '@playwright/test';
import { axeViolations, openPatients, signInAs } from '../e2e/helpers';
import { readFileSync } from 'node:fs';

test('EHR reconciliation requires identity confirmation, adds only selected medications and prevents a repeat import', async ({ page }) => {
  const code = 'SYN-' + crypto.randomUUID().slice(0, 8);
  await signInAs(page, 'alice', '/workspace');
  await openPatients(page);
  await page.getByRole('link', { name: 'Import from EHR' }).click();
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/v1/patients')) writes.push(new URL(r.url()).pathname);
  });
  const check = async () => {
    await page.getByLabel('Local patient code').fill(code);
    await page.getByRole('button', { name: 'Check chart' }).click();
  };
  expect(await axeViolations(page)).toEqual([]);
  await page.getByRole('button', { name: 'Use sample record' }).click();
  await check();
  const create = page.getByRole('button', { name: 'Create chart and continue' });
  await expect(create).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);
  expect(writes).toEqual([]);
  await page.getByRole('checkbox', { name: /needs a new chart/ }).check();
  await create.click();
  const add = page.getByRole('button', { name: 'Add selected medications' });
  await expect(add).toBeDisabled();
  await expect(page.getByText('Needs a verified code')).toBeVisible();
  await expect(page.getByText('Not an active order')).toBeVisible();
  expect(writes).toHaveLength(2);
  await page.getByRole('checkbox', { name: /Taking clopidogrel/i }).check();
  expect(await axeViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await add.click();
  await expect(page.getByText('1 added to chart')).toBeVisible();
  expect(writes).toHaveLength(3);
  await page.getByRole('link', { name: 'Open patient chart' }).click();
  await expect(page.getByRole('heading', { name: code, level: 1 })).toBeVisible();
  await openPatients(page);
  await page.getByRole('link', { name: 'Import from EHR' }).click();
  await page.getByText('File requirements').click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download sample file' }).click();
  const sample = readFileSync(await (await downloaded).path(), 'utf8');
  const upload = page.getByLabel('Choose FHIR file');
  await upload.setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(sample.replaceAll('1962-05-08', '1962-05-09')) });
  await check();
  await expect(page.getByText('Identity conflict. Import on hold.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review medications' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Change source' }).click();
  await page.getByRole('button', { name: 'Use sample record' }).click();
  await check();
  await page.getByRole('checkbox', { name: /same patient/ }).check();
  await page.getByRole('button', { name: 'Review medications' }).click();
  await expect(page.getByText('Already in chart')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Taking clopidogrel/i })).toHaveCount(0);
  expect(writes).toHaveLength(3);
});

test('a lost medication response is checked against the chart before retrying the remaining orders', async ({ page }) => {
  await signInAs(page, 'alice', '/patients/new?source=ehr');
  await page.getByRole('button', { name: 'Use sample record' }).click();
  await page.getByLabel('Local patient code').fill('SYN-' + crypto.randomUUID().slice(0, 8));
  await page.getByRole('button', { name: 'Check chart' }).click();
  await page.getByRole('checkbox', { name: /needs a new chart/ }).check();
  await page.getByRole('button', { name: 'Create chart and continue' }).click();
  await page.getByRole('checkbox', { name: /Taking clopidogrel/i }).check();
  await page.getByRole('checkbox', { name: /Taking simvastatin/i }).check();
  let attempts = 0;
  await page.route('**/api/v1/patients/*/medications', async (route) => {
    if (route.request().method() !== 'POST' || ++attempts !== 1) return route.continue();
    const result = await route.fetch();
    expect(result.status()).toBe(201);
    await route.abort('failed');
  });
  const add = page.getByRole('button', { name: 'Add selected medications' });
  await add.click();
  await expect(page.getByRole('alert')).toContainText(/could not be saved/);
  await add.click();
  await expect(page.getByText('Chart changed', { exact: true })).toBeVisible();
  expect(attempts).toBe(1);
  await add.click();
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  expect(attempts).toBe(2);
});

test('a changed identity version stops medication imports before the first write', async ({ page }) => {
  await signInAs(page, 'alice', '/patients/new?source=ehr');
  await page.getByRole('button', { name: 'Use sample record' }).click();
  await page.getByLabel('Local patient code').fill('SYN-' + crypto.randomUUID().slice(0, 8));
  await page.getByRole('button', { name: 'Check chart' }).click();
  await page.getByRole('checkbox', { name: /needs a new chart/ }).check();
  await page.getByRole('button', { name: 'Create chart and continue' }).click();
  await page.getByRole('checkbox', { name: /Taking clopidogrel/i }).check();
  let posts = 0;
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/medications')) posts++;
  });
  await page.route('**/api/v1/patients/*/demographics', async (route) => {
    const result = await route.fetch();
    const data = await result.json();
    await route.fulfill({ response: result, json: { ...data, version: data.version + 1 } });
  });
  await page.getByRole('button', { name: 'Add selected medications' }).click();
  await expect(page.getByRole('alert')).toContainText(/Unable to confirm/);
  expect(posts).toBe(0);
});
