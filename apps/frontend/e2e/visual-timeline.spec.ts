import { expect, test } from '@playwright/test';
import { axeViolations, signInAs } from './helpers';

// Real sign-in and patient page. The foundation API lacks demographics, so supply a synthetic chart with fixed local-noon dates.
const patientId = '0f8fad5b-d9cb-469f-a165-70867728950e';
const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T12:00:00.000Z`;
const medicationId = '88888888-8888-4888-8888-888888888888';
const reportId = '11111111-1111-4111-8111-111111111111';
const base = {
  patientId,
  createdBy: 'person-1',
  current: true,
  version: 1,
};
const medication = {
  ...base,
  id: medicationId,
  entryId: medicationId,
  rxcui: '5470',
  name: 'hydralazine',
  listVersion: 'b'.repeat(64),
  status: 'active',
  startMonth: '2026-11',
  stopMonth: null,
  source: 'clinician-entered',
  createdAt: at(8),
};
const followups = [12, 21].map((date, i) => ({
  ...base,
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${i}`,
  threadId: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${i}`,
  patientLabel: 'SYN-004',
  medicationId,
  medicationName: medication.name,
  decisionId: null,
  createdAt: at(date),
  action: i ? 'document' : 'schedule',
  note: 'Synthetic check-in',
  noteRedacted: false,
  next: i ? null : { date: '2026-11-30', timezone: 'America/Puerto_Rico', assignee: 'person-1' },
  assessment: i
    ? { date: '2026-11-21', timezone: 'America/Puerto_Rico', response: 'unchanged', symptoms: 'none-reported', adherence: 'taking-reported', source: 'patient-reported' }
    : null,
  dueState: i ? 'closed' : 'upcoming',
  needsReassignment: false,
}));
const report = {
  id: reportId,
  patientId,
  type: 'structured',
  filename: 'report.json',
  sizeBytes: 1,
  status: 'processed',
  fileUploaded: true,
  contentType: 'application/json',
  sha256: null,
  createdAt: at(4),
  updatedAt: at(4),
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`History keeps its list and opens visual events by keyboard in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    let reads = 0;
    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const serve = (json: unknown, status = 200) => {
        reads++;
        return route.fulfill({ json, status, headers: { 'access-control-allow-origin': 'http://127.0.0.1:4173', 'access-control-allow-credentials': 'true' } });
      };
      if (route.request().method() !== 'GET') return route.continue();
      if (path === `/patients/${patientId}`) return serve({ id: patientId, label: 'SYN-004', createdAt: at(1), updatedAt: at(1) });
      if (path === `/patients/${patientId}/demographics`) return serve({ error: { details: [{ reason: 'no-demographics' }] } }, 404);
      if (path === `/patients/${patientId}/medications`) return serve({ items: [medication] });
      if (path === `/patients/${patientId}/followups`) {
        const thread = url.searchParams.get('threadId');
        return serve({
          currentActor: 'person-1',
          items: followups.filter((item) => !thread || item.threadId === thread),
          page: 1,
          hasMore: false,
          counts: { overdue: 0, today: 0, upcoming: 1, unassigned: 0 },
        });
      }
      if (path === '/reports') return serve({ data: [report], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } });
      if (path === `/reports/${reportId}/patient-link`) return serve({ error: { code: 'PIPELINE_DISABLED', message: 'Off' } }, 503);
      if (path === '/evaluations') return serve({ data: [], meta: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
      return route.continue();
    });
    await signInAs(page, 'alice', `/patients/${patientId}?tab=history`);
    const timeline = page.getByRole('region', { name: 'Timeline' });
    const list = timeline.getByRole('list');
    await expect(list.getByRole('listitem')).toHaveCount(5);
    await expect(timeline.getByRole('alert')).toHaveCount(0);
    await timeline.screenshot({ path: test.info().outputPath('list-history.png') });
    const baseline = reads;
    const visual = timeline.getByRole('button', { name: 'Visual' });
    await visual.focus();
    await page.keyboard.press('Enter');
    await expect(visual).toBeFocused();
    await expect(timeline.getByRole('link', { name: /Follow-up documented/ })).toHaveAttribute('href', /followup=.*#followups/);
    await expect(timeline.getByRole('button', { pressed: true, name: /Follow-up documented/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await timeline.screenshot({ path: test.info().outputPath('visual-history.png') });
    const earlier = timeline.getByRole('button', { name: 'Earlier dates' });
    const medicine = timeline.getByRole('button', { name: /Medication added/ });
    for (let i = 0; i < 4 && !(await medicine.count()); i++) await earlier.click();
    await medicine.press('Space');
    await expect(timeline.getByRole('link', { name: /Medication added/ })).toHaveAttribute('href', /#medications-heading$/);
    await timeline.getByRole('button', { name: 'List' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(5);
    expect(reads).toBe(baseline);
    await visual.click();
    await page.getByRole('tab', { name: 'Medications' }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(visual).toHaveAttribute('aria-pressed', 'true');
  });
}
