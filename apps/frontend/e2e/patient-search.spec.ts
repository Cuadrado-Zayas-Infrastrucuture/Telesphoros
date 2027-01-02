import { expect, test, type Page } from '@playwright/test';
import { axeViolations, openPatients, signInAs } from './helpers';

// Spec 040 slice B: the Patients list finds a patient who is not on the loaded pages, by asking the real backend (in-memory store) to search
// every patient. Twenty-five synthetic patients are made by the test, so the oldest is never on the first page of twenty, newest first.

async function signInAndMakePatients(page: Page, count: number) {
  const me = page.waitForResponse((response) => response.url().endsWith('/api/v1/me'));
  await signInAs(page, 'alice', '/workspace');
  const authenticated = await me;
  const api = new URL(authenticated.url()).origin;
  const headers = { Authorization: authenticated.request().headers().authorization! };
  // A prefix of this run's own, so the search counts only these patients, whatever other tests have made.
  const prefix = `SYN-${crypto.randomUUID().slice(0, 8)}`;
  const labels: string[] = [];
  for (let index = 0; index < count; index++) {
    const created = await page.request.post(`${api}/api/v1/patients`, { headers, data: { label: `${prefix}-${index}` } });
    expect(created.status()).toBe(201);
    labels.push(`${prefix}-${index}`);
  }
  return { prefix, labels };
}

test('finds the oldest of 25 patients, which is not on the loaded page, by typing alone', async ({ page }) => {
  const { prefix, labels } = await signInAndMakePatients(page, 25);
  const oldest = labels[0]!;
  await openPatients(page);
  const roster = page.getByRole('region', { name: 'Patient records' });
  await expect(roster.getByRole('link', { name: labels[24]!, exact: true })).toBeVisible();

  await page.screenshot({ path: test.info().outputPath('roster.png') });
  const field = roster.getByRole('textbox', { name: 'Find a patient' });
  await field.fill(oldest);
  // Spec 040 D4 as amended: typing alone reaches the server, with nothing to press.
  await expect(roster.getByRole('link', { name: oldest, exact: true })).toBeVisible();
  await expect(roster.getByText('Searched all patients: 1 match.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);

  // The prefix matches all 25: one page of 20, then More matches for the other 5, the oldest last.
  await field.fill(prefix);
  await field.press('Enter');
  await expect(roster.getByText('Searched all patients: 25 matches.')).toBeVisible();
  await expect(roster.getByRole('link', { name: oldest, exact: true })).toHaveCount(0);
  await roster.getByRole('button', { name: 'More matches' }).click();
  await expect(roster.getByRole('link', { name: oldest, exact: true })).toBeVisible();
  await expect(roster.getByRole('button', { name: 'More matches' })).toHaveCount(0);

  // Clearing the text returns to the loaded list.
  await field.fill('');
  await expect(roster.getByRole('button', { name: 'More patients' })).toBeVisible();
  await expect(roster.getByText('Typing searches every patient.', { exact: true })).toBeVisible();
});

test('by keyboard: type a label, Enter searches, Tab reaches the match and Enter opens the patient', async ({ page }) => {
  const { labels } = await signInAndMakePatients(page, 25);
  const oldest = labels[0]!;
  await openPatients(page);
  const roster = page.getByRole('region', { name: 'Patient records' });
  const field = roster.getByRole('textbox', { name: 'Find a patient' });
  await field.focus();
  await page.keyboard.type(oldest);
  await page.keyboard.press('Enter');
  const match = roster.getByRole('link', { name: oldest, exact: true });
  await expect(match).toBeVisible();
  await match.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: oldest })).toBeVisible();
});

test('from Home: typing finds the oldest of 25 patients, and the match, or the whole code and Enter, opens it (spec 066)', async ({ page }) => {
  const { labels } = await signInAndMakePatients(page, 25);
  const oldest = labels[0]!;
  const search = page.getByRole('main').getByRole('search');
  await search.getByRole('textbox', { name: 'Find a patient' }).fill(oldest);
  await expect(search.getByText('Searched all patients: 1 match.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  await search.getByRole('link', { name: oldest, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: oldest })).toBeVisible();
  // In a hurry: the whole code and Enter, nothing else.
  await page.goBack();
  await search.getByRole('textbox', { name: 'Find a patient' }).fill(oldest);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: oldest })).toBeVisible();
});

test('Home keeps follow-up actions in place while an exact patient match loads and clears', async ({ page }) => {
  const { labels } = await signInAndMakePatients(page, 1);
  const field = page.getByRole('textbox', { name: 'Find a patient' });
  const action = page.getByRole('link', { name: 'All follow-ups', exact: true });
  await expect(action).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const top = () => action.evaluate((link) => link.getBoundingClientRect().top + window.scrollY);
  const initial = await top();
  await field.fill(labels[0]!);
  await expect(field).toHaveAccessibleDescription('Searching all patients…');
  expect(await top()).toBeCloseTo(initial, 0);
  await expect(page.getByRole('list', { name: 'Matching patients' }).getByRole('link', { name: labels[0]!, exact: true })).toBeVisible();
  expect(await top()).toBeCloseTo(initial, 0);
  await page.getByRole('button', { name: 'Clear patient search' }).click();
  expect(await top()).toBeCloseTo(initial, 0);
});
