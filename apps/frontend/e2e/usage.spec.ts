import { expect, test, type Page } from '@playwright/test';
import type { UsageDaysDto } from '@telesphoros/shared-types';
import { axeViolations, signInAs } from './helpers';

const savedDark = (page: Page) => page.addInitScript(() => { window.localStorage.setItem('telesphoros.storage-consent.v1', JSON.stringify({ version: 1, preferences: true })); window.localStorage.setItem('telesphoros.theme', 'dark'); });

test('an administrator reads usage from the real API: two named months and storage', async ({ page }) => {
  await signInAs(page, 'carol', '/usage');
  await expect(page.getByRole('heading', { level: 1, name: 'Usage' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Usage' })).toHaveCSS('text-wrap-style', 'balance');
  await expect(page.getByText("Your organization's activity and storage. Months are in Puerto Rico time.")).toHaveCSS('text-wrap-style', 'pretty');
  await expect(page.getByRole('region', { name: 'Storage' }).locator('p').first()).toHaveCSS('text-wrap-style', 'pretty');
  await expect(page.getByRole('region', { name: /, so far$/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Storage' }).getByText('Report files', { exact: true })).toBeVisible();
  for (const value of await page.getByRole('region', { name: 'Storage' }).locator('dd').all()) {
    await expect(value).toHaveCSS('font-variant-numeric', /tabular-nums/);
  }
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an administrator reads the calendar from the real API: this year, each day named, and the month table (spec 028)', async ({ page }) => {
  await signInAs(page, 'carol', '/usage');
  const calendar = page.getByRole('region', { name: 'Reports uploaded per day' });
  const grid = calendar.getByRole('grid');
  await expect(grid).toBeVisible();
  const year = new Date().getUTCFullYear();
  // The month table is folded under the chart (spec 062 D9): hidden until "Monthly figures" opens it.
  await expect(calendar.getByRole('table')).toBeHidden();
  const figures = calendar.getByText('Monthly figures', { exact: true });
  expect((await figures.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await figures.click();
  await expect(calendar.getByRole('table', { name: new RegExp(`^Reports uploaded per month, (${year}|${year - 1})$`) })).toBeVisible();
  await expect(calendar.getByRole('table').getByRole('row')).toHaveCount(13);
  await expect(calendar.getByRole('table').locator('td').first()).toHaveCSS('font-variant-numeric', /tabular-nums/);
  await expect(grid.locator('[role="gridcell"][tabindex="0"]')).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the charts are complete when the data arrives: nothing animates, and the bars are the same 500 ms later (spec 062 D4)', async ({ page }) => {
  await signInAs(page, 'carol', '/usage');
  const chart = page.locator('[data-chart="usage-month-bars"]');
  await expect(chart.getByRole('slider')).toBeVisible();
  const trend = page.locator('[data-slot="usage-trend"]').first();
  await expect(trend.locator('[data-slot="skeleton"]')).toHaveCount(0);
  const state = () =>
    page.evaluate(() => ({
      running: [...document.querySelectorAll('[data-chart="usage-month-bars"], [data-slot="usage-trend"]')].flatMap((element) => element.getAnimations({ subtree: true })).length,
      bars: [...document.querySelectorAll('[data-chart="usage-month-bars"] path[data-key]')].map((bar) => bar.getAttribute('d')),
      lines: [...document.querySelectorAll('[data-slot="usage-trend"] polyline')].map((line) => line.getAttribute('points')),
    }));
  const first = await state();
  expect(first.running).toBe(0);
  await page.waitForTimeout(500);
  expect(await state()).toEqual(first);
});

test('the month chart reads months from one tab stop (spec 062 D8)', async ({ page }) => {
  // Use the current year's Puerto Rico date from the chart request, excluding January's previous-year fetch.
  const calendar = page.waitForResponse((response) => response.request().method() === 'GET' && response.url().endsWith('/api/v1/usage/days'));
  await signInAs(page, 'carol', '/usage');
  const { year, today }: UsageDaysDto = await (await calendar).json();
  const suffix = today.startsWith(`${year}-01-`) ? ', so far' : '';
  const january = new RegExp(`^January ${year}${suffix}: .+`);
  const slider = page.getByRole('slider', { name: 'Reports uploaded per month, explore by month' });
  await expect(slider).toHaveAttribute('aria-valuetext', /, so far: /);
  await slider.focus();
  // Move away first so Home must change the selection even when January is the current month.
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow', '12');
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await expect(slider).toHaveAttribute('aria-valuetext', january);
  await expect(page.locator('[data-chart="usage-month-bars"] p').last()).toHaveText((await slider.getAttribute('aria-valuetext'))!);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-chart="usage-month-bars"] p').last()).toHaveText('Point at a month, or use the arrow keys, to see its count.');
});

test('the Usage page does not scroll sideways, and no two month labels touch (spec 062)', async ({ page }) => {
  await signInAs(page, 'carol', '/usage');
  await expect(page.locator('[data-chart="usage-month-bars"]').getByRole('slider')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const boxes = await page.locator('[data-chart="usage-month-bars"] [data-part="axis"] span').evaluateAll((labels) =>
    labels.filter((label) => getComputedStyle(label).display !== 'none').map((label) => label.getBoundingClientRect().toJSON() as DOMRect),
  );
  expect(boxes.length).toBeGreaterThanOrEqual(4);
  for (let index = 1; index < boxes.length; index++) expect(boxes[index - 1]!.right).toBeLessThan(boxes[index]!.left);
});

for (const dark of [false, true]) {
  test(`the Usage page has no WCAG A/AA violations in the ${dark ? 'dark' : 'light'} theme`, async ({ page }, info) => {
    if (dark) await savedDark(page);
    await signInAs(page, 'carol', '/usage');
    await expect(page.getByRole('region', { name: 'Storage' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Reports uploaded per day' }).getByRole('grid')).toBeVisible();
    // The charts (spec 062) are loaded too, so axe and the screenshot see them, not their placeholders.
    await expect(page.locator('[data-chart="usage-month-bars"]').getByRole('slider')).toBeVisible();
    await expect(page.locator('[data-slot="usage-trend"] [data-slot="skeleton"]')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await page.screenshot({ path: `test-results/usage/usage-loaded-${dark ? 'dark' : 'light'}-${info.project.name}.png`, fullPage: true });
  });
}

test('a clinician is offered no Usage link, and /usage refuses them without asking the API', async ({ page }) => {
  const usageRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/usage') usageRequests.push(request.url());
  });
  await signInAs(page, 'alice', '/usage');
  await expect(page.getByRole('heading', { level: 1, name: 'You do not have access to this page' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Usage', exact: true })).toHaveCount(0);
  expect(usageRequests).toEqual([]);
});
