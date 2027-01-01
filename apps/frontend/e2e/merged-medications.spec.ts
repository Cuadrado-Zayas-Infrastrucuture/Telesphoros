import { expect, test } from '@playwright/test';
import { axeViolations, signInAs } from './helpers';

// Real shell and sign-in with synthetic responses for the PostgreSQL-only chart workflow.
test('review a merged EHR link and open the read-only medications before editing anything', async ({ page }) => {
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
  let imports = 0;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/api/v1'.length);
    const serve = (json: unknown) => route.fulfill({ json, headers: { 'access-control-allow-origin': 'http://127.0.0.1:4173', 'access-control-allow-credentials': 'true' } });
    if (route.request().method() === 'OPTIONS') return route.continue();
    if (path === '/ehr-intake/lookup') return serve({ patientId: original, mergedInto: kept, linkId, mergeDecisionId });
    if (path === '/ehr-intake/confirm') {
      confirmations.push(route.request().postDataJSON().target);
      return serve({ patientId: kept, linkId: crypto.randomUUID(), version: 1 });
    }
    if (path === '/ehr-intake/import') imports++;
    for (const id of [original, kept]) {
      if (path === `/patients/${id}`) return serve({ id, label: id === kept ? 'SYN-777' : 'SYN-004', createdAt, updatedAt: createdAt, mergedInto: id === kept ? null : kept });
      if (path === `/patients/${id}/demographics`)
        return serve({ ...version, patientId: id, versions: [version], current: true, givenName: 'Elena', familyName: 'Rivera', dateOfBirth: '1962-05-08', ageYears: 64 });
    }
    if (path === `/patients/${kept}/medications`) return serve({ items: url.searchParams.get('scope') === 'group' ? rows : [] });
    if (path === `/patients/${kept}/medications/drugs`) return serve({ list });
    if (path === `/patients/${kept}/genomic-profile`)
      return serve({ patientId: kept, clinicalUse: 'not-approved', capped: false, genes: [], awaitingLinkReview: [], medications: [], check: null });
    if (path.endsWith('/followups')) return serve({ currentActor: 'synthetic', items: [], page: 1, hasMore: false, counts: { overdue: 0, today: 0, upcoming: 0, unassigned: 0 } });
    return route.continue();
  });
  await signInAs(page, 'alice', '/patients/new?source=ehr');
  await page.getByRole('button', { name: 'Use sample record' }).click();
  const submit = page.getByRole('button', { name: 'Replace link and review medications' });
  await expect(submit).toBeDisabled();
  expect(confirmations).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  const confirm = page.getByRole('checkbox', { name: /I verified both charts/ });
  await confirm.focus();
  await confirm.press('Space');
  await page.keyboard.press('Tab');
  await expect(submit).toBeFocused();
  await submit.press('Enter');
  await expect(page.getByText('Stopped in chart')).toBeVisible();
  await expect(page.getByText('Already in chart')).toHaveCount(2);
  expect(confirmations).toEqual([{ patientId: kept, version: 1, replace: { patientId: original, version: 1, linkId, mergeDecisionId } }]);
  await page.getByRole('link', { name: 'Open patient chart' }).click();
  const panel = page.getByRole('region', { name: 'Medications from merged charts' });
  await expect(panel.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'No active medications are recorded on this chart.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Review medications on this chart.' })).toHaveAttribute('href', `/patients/${kept}#medications-heading`);
  await panel.getByRole('button', { name: 'Show all 20 medications' }).press('Enter');
  await expect(panel.getByRole('listitem')).toHaveCount(20);
  await expect(panel.getByRole('link').first()).toHaveAttribute('href', `/patients/${original}#medications-heading`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(imports).toBe(0);
});
