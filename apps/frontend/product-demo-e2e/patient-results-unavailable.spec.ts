import { expect, test } from '@playwright/test';
import { openPatients, signInAs } from '../e2e/helpers';

test('the storage prototype reports disabled processing without inventing stored results', async ({ page }) => {
  await signInAs(page, 'alice', '/workspace');
  await openPatients(page); // specs/034 D2
  await page.getByRole('link', { name: 'Add patient', exact: true }).click();
  const label = `SYN-RESULTS-${crypto.randomUUID().slice(0, 8)}`;
  await page.getByRole('textbox', { name: 'Synthetic patient label', exact: true }).fill(label);
  await page.getByRole('button', { name: 'Create patient', exact: true }).click();
  await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
  // The results are read with their tab (specs/038 D4, specs/066 5.1): no button opens them.
  await page.getByRole('tab', { name: 'History' }).click();
  const results = page.getByRole('region', { name: 'Recorded results', exact: true });
  // Processing off is how this environment is set up: a status, not an alert, and no retry that could not help (specs/041 D4).
  await expect(results.getByText('Stored results are unavailable while report processing is disabled.', { exact: true })).toBeVisible();
  await expect(results.getByRole('alert')).toHaveCount(0);
  await expect(results.getByRole('button', { name: 'Retry stored results', exact: true })).toHaveCount(0);
  await expect(results.getByRole('button', { name: 'Record decision', exact: true })).toHaveCount(0);
  await expect(results.getByText('No stored evaluations for this patient.', { exact: true })).toHaveCount(0);
});
