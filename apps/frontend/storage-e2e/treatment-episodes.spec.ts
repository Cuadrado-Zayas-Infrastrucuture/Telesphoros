import { expect, test, type Page } from '@playwright/test';
import { axeViolations, openFollowups, openPatients, signInAs } from '../e2e/helpers';

async function createPatientWithMedication(page: Page) {
  await signInAs(page, 'alice', '/workspace');
  await openPatients(page);
  const label = `SYN-EP-${crypto.randomUUID().slice(0, 8)}`;
  await page.getByRole('link', { name: 'Add patient' }).click();
  await page.getByLabel('Synthetic patient label').fill(label);
  await page.getByRole('button', { name: 'Create patient' }).click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible();

  const medications = page.getByRole('region', { name: 'Medications' });
  await medications.getByRole('button', { name: 'Add medication' }).click();
  await medications.getByRole('combobox', { name: 'Drug', exact: true }).fill('hydralaz');
  await medications.getByRole('option', { name: 'hydralazine', exact: true }).click();
  await medications.getByRole('button', { name: 'Save medication', exact: true }).click();
  await expect(medications.getByRole('heading', { name: 'hydralazine' })).toBeVisible();
  return new URL(page.url()).pathname;
}

test('clinicians record treatment episodes and structured baseline/follow-up observations; reviewers read without writes; cohort summary updates', async ({ page, browser }, info) => {
  const path = await createPatientWithMedication(page);

  await page.getByRole('tab', { name: 'History' }).click();
  const episodes = page.getByRole('region', { name: 'Treatment episodes' });
  await expect(episodes.getByText('No treatment episodes recorded yet.')).toBeVisible();

  await episodes.getByRole('button', { name: 'Start treatment episode' }).click();
  const episodeForm = episodes.getByRole('form', { name: 'Start treatment episode' });
  await episodeForm.getByLabel('Dose (optional)').fill('25');
  await episodeForm.getByLabel('Dose unit (UCUM)').fill('mg');
  await episodeForm.getByLabel('Frequency').fill('twice daily');
  await episodeForm.getByLabel('PGx-guided treatment choice').check();
  await episodeForm.getByRole('button', { name: 'Save treatment episode' }).click();

  await expect(episodes.getByText('Treatment episode saved.')).toBeVisible();
  await expect(episodes.getByText(/hydrALAZINE/i)).toBeVisible();
  await expect(episodes.getByText(/25 mg · Oral · twice daily/)).toBeVisible();
  await expect(episodes.getByText(/PGx-guided/)).toBeVisible();

  await episodes.getByRole('button', { name: 'Observations (0)' }).click();
  await episodes.getByRole('button', { name: 'Record observation' }).click();
  const obsForm = episodes.getByRole('form', { name: 'Record observation' });
  await obsForm.getByLabel('Instrument (optional)').selectOption('BP-systolic');
  await expect(obsForm.getByLabel('Score unit (UCUM)')).toHaveValue('mm[Hg]');
  await obsForm.getByLabel('Score (optional)').fill('152');
  await obsForm.getByLabel('Adherence').selectOption('taking-reported');
  await obsForm.getByRole('button', { name: 'Save observation' }).click();
  await expect(episodes.getByText('Observation saved.')).toBeVisible();
  await expect(episodes.getByText(/Systolic blood pressure: 152 mm\[Hg\]/)).toBeVisible();
  await expect(episodes.getByText(/Baseline recorded · 1 observation/)).toBeVisible();

  await episodes.getByRole('button', { name: 'Record observation' }).click();
  const followupForm = episodes.getByRole('form', { name: 'Record observation' });
  await expect(followupForm.getByLabel('Observation kind')).toHaveValue('follow-up');
  await followupForm.getByLabel('Outcome').selectOption('improved');
  await followupForm.getByLabel('Instrument (optional)').selectOption('BP-systolic');
  await followupForm.getByLabel('Score (optional)').fill('128');
  await followupForm.getByRole('button', { name: 'Save observation' }).click();
  await expect(episodes.getByText(/Systolic blood pressure: 128 mm\[Hg\]/)).toBeVisible();
  await expect(episodes.getByText(/Latest outcome: Improved/)).toBeVisible();

  await episodes.getByRole('button', { name: 'Update episode' }).click();
  const updateForm = episodes.getByRole('form', { name: 'Update treatment episode' });
  await updateForm.getByLabel('Status').selectOption('completed');
  await updateForm.getByRole('button', { name: 'Save episode update' }).click();
  await expect(episodes.getByText(/Version 2/)).toBeVisible();

  await episodes.getByRole('button', { name: 'History' }).click();
  await expect(episodes.getByText(/Version 2 \(current\)/)).toBeVisible();
  await expect(episodes.getByText(/Version 1 \(earlier\)/)).toBeVisible();

  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
    await page.evaluate(async () => {
      document.documentElement.getBoundingClientRect();
      await Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => undefined)),
      );
    });
    expect(await axeViolations(page)).toEqual([]);
    if (info.project.name === 'desktop-1280') {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }

  // Reviewer reads episodes, observations and history with zero write controls.
  const reviewer = await browser.newPage();
  await signInAs(reviewer, 'gina', `${path}#treatment-episodes`);
  const reviewerSection = reviewer.getByRole('region', { name: 'Treatment episodes' });
  await expect(reviewerSection.getByText(/hydrALAZINE/i)).toBeVisible();
  await expect(reviewerSection.getByRole('button', { name: 'Start treatment episode' })).toHaveCount(0);
  await expect(reviewerSection.getByRole('button', { name: 'Update episode' })).toHaveCount(0);
  await reviewerSection.getByRole('button', { name: 'Observations (2)' }).click();
  await expect(reviewerSection.getByText(/Systolic blood pressure: 128 mm\[Hg\]/)).toBeVisible();
  await expect(reviewerSection.getByRole('button', { name: 'Record observation' })).toHaveCount(0);
  await reviewer.close();

  // Clinic cohort summary on Follow-ups reflects the committed episode with explicit denominators.
  const followupsMain = await openFollowups(page);
  await followupsMain.getByRole('button', { name: /Treatment episode outcomes/ }).click();
  const summary = followupsMain.getByRole('region', { name: 'Treatment episode outcomes' });
  await expect(summary.getByText(/episodes? across \d+ patients? · \d+ PGx-guided/)).toBeVisible();
  await expect(summary.getByText(/Paired baseline and follow-up: [1-9]\d*/)).toBeVisible();
});
