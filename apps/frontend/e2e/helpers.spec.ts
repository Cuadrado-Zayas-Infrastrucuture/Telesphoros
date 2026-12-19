import { expect, test } from '@playwright/test';
import { axeViolations } from './helpers';

// The accessibility check itself: pale text is reported, and text on its way from pale to dark is judged by the colour it ends on.
const heading = '<!doctype html><html lang="en"><head><title>Synthetic</title></head><body><main><h1 style="color: #ddd; background: #fff">Synthetic</h1></main></body></html>';

test('axeViolations reports text that is too pale', async ({ page }) => {
  await page.setContent(heading);
  expect(await axeViolations(page)).toEqual(['color-contrast (1)']);
});

test('axeViolations waits for a colour change in progress', async ({ page }) => {
  await page.setContent(heading);
  await page.locator('h1').evaluate((element) => {
    element.style.transition = 'color 2s linear';
    void getComputedStyle(element).color; // the change starts from the colour computed here
    element.style.color = '#111';
  });
  expect(await axeViolations(page)).toEqual([]);
});
