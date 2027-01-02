import { createRequire } from 'node:module';
import { expect, test, type Page, type Route } from '@playwright/test';
import { openPatients, signInWithPatient } from './helpers';

const require = createRequire(import.meta.url);

// Spec 044 slice B part 2 (plan-slice-b2.md section 5): the genomic profile in a real browser, at the two widths every browser test runs at
// (375 and 1280 px), light and dark, by keyboard. The e2e backend holds no evaluations, so the profile route is served here from a fixture;
// the rest of the patient page is the real app against the real e2e API. Invented genes and phenotypes and placeholder wording: nothing here
// is CPIC content.
const EVALUATION = '66666666-6666-4666-8666-666666666666';
const REPORT = '11111111-1111-4111-8111-111111111111';
const RESULT = '55555555-5555-4555-8555-555555555551';

type Profile = ReturnType<typeof profileFor>;
const profileFor = (patientId: string) => ({
  patientId,
  clinicalUse: 'not-approved',
  capped: false,
  genes: [
    {
      gene: 'GENEA',
      status: 'resolved',
      sources: [
        {
          evaluationId: EVALUATION,
          reportId: REPORT,
          evaluatedAt: '2026-11-04T00:00:00Z',
          state: 'canonical',
          phenotype: 'Poor Metabolizer',
          diplotype: '*2/*2',
          activityScore: null,
          reasonCode: null,
        },
      ],
    },
  ],
  awaitingLinkReview: [],
  medications: [
    {
      rxcui: '36567',
      name: 'simvastatin',
      word: 'review',
      knowledgeChanged: false,
      conflict: false,
      results: [
        {
          evaluationId: EVALUATION,
          resultId: RESULT,
          outcome: 'shown',
          reasonCode: null,
          strength: 'Strong',
          recommendationText: '[Synthetic recommendation text]',
          implication: null,
          citation: { guidelineId: 'syn-guideline', guidelineVersion: '1', locator: { table: 'Table 2', row: 'Synthetic Poor' }, verification: 'verified' },
          genes: ['GENEA'],
          scope: 'synthetic-patient-signed-knowledge',
        },
      ],
    },
  ],
  check: null,
  modifierLists: { loaded: false },
  classComparisons: [
    {
      id: 'statins',
      label: 'Statins (HMG-CoA reductase inhibitors)',
      atcPrefix: 'C10AA',
      sourceCitation: 'WHO ATC C10AA; CPIC Statins Guideline (2022)',
      activeMedicationRxcuis: ['36567'],
      peers: [
        {
          rxcui: '36567',
          name: 'simvastatin',
          displayName: 'simvastatin',
          isActiveMedication: true,
          evaluatedInStoredReports: true,
          check: {
            rxcui: '36567',
            name: null,
            word: 'review',
            knowledgeChanged: false,
            conflict: false,
            results: [
              {
                evaluationId: EVALUATION,
                resultId: RESULT,
                outcome: 'shown',
                reasonCode: null,
                strength: 'Strong',
                recommendationText: '[Synthetic recommendation text]',
                implication: null,
                citation: { guidelineId: 'syn-guideline', guidelineVersion: '1', locator: { table: 'Table 2', row: 'Synthetic Poor' }, verification: 'verified' },
                genes: ['GENEA'],
                scope: 'synthetic-patient-signed-knowledge',
              },
            ],
          },
          genes: ['GENEA'],
        },
        {
          rxcui: '301542',
          name: 'rosuvastatin',
          displayName: 'rosuvastatin',
          isActiveMedication: false,
          evaluatedInStoredReports: false,
          check: null,
          genes: ['GENEA', 'ABCG2'],
        },
      ],
    },
  ],
});

const section = (page: Page) => page.locator('section[aria-labelledby="genomic-profile-heading"]');

/** Opens the patient's page the way a person does: the Patients list, then the patient's link (a reload would lose the in-memory session). */
async function openPatientPage(page: Page, label: string) {
  await openPatients(page);
  await expect(page.getByRole('list', { name: 'Patients' })).toBeVisible();
  const link = page.getByRole('link', { name: label, exact: true });
  const more = page.getByRole('button', { name: 'More patients', exact: true });
  for (let attempts = 0; attempts < 100 && (await link.count()) === 0; attempts++) {
    if ((await more.count()) === 0) break;
    await more.click();
    await expect.poll(async () => (await link.count()) > 0 || (await more.count()) === 0 || (await more.isEnabled())).toBe(true);
  }
  await link.click();
}

/** Signs in, creates a synthetic patient, serves its profile from the fixture and opens its page. */
async function openProfile(
  page: Page,
  colorScheme: 'light' | 'dark',
  serve: (patientId: string) => unknown = profileFor,
  summary = '1 of 1 current medication has guidance to review',
) {
  await page.emulateMedia({ colorScheme });
  const patient = await signInWithPatient(page);
  // The API is another origin than the app, so the browser reads a fulfilled response only with the CORS headers the real API would send.
  const fulfil = (route: Route, status: number, body: unknown) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': route.request().headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', vary: 'Origin' },
      body: JSON.stringify(body),
    });
  await page.route(
    (url) => url.pathname === `/api/v1/patients/${patient.id}/genomic-profile`,
    (route) => fulfil(route, 200, serve(patient.id)),
  );
  // The e2e API runs on the in-memory store, which by design has no demographics: they are ledgered records (spec 025 D5), the ledger exists only
  // on PostgreSQL, so the route answers 503 (UnavailablePatientDemographicsRepository, storage.module.ts). No setting in playwright.config.ts changes
  // that. Without them the page shows its "identity could not be loaded" state, which hides "Record a decision" (patient-identity-unknown.spec.ts
  // tests that state), so answer as the PostgreSQL API does for a patient with none recorded yet.
  // The real route is browser-tested on PostgreSQL in storage-e2e/patient-demographics.spec.ts (the nightly e2e-storage suite).
  await page.route(
    (url) => url.pathname === `/api/v1/patients/${patient.id}/demographics`,
    (route) => fulfil(route, 404, { error: { code: 'not-found', message: 'No demographics are recorded.', details: [{ reason: 'no-demographics' }] } }),
  );
  await page.route(
    (url) => url.pathname === '/api/v1/lab-orders',
    (route) => fulfil(route, 200, { data: [] }),
  );
  await openPatientPage(page, patient.label);
  try {
    await expect(section(page)).toContainText(summary, { timeout: 15_000 });
  } catch (error) {
    // Say where the browser was and what the page showed, so a failure in CI can be read without the screenshot.
    const shown = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 2000);
    throw new Error(`The genomic profile did not show at ${page.url()}. The page said: ${shown}`, { cause: error });
  }
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

/** Opens a medicine from the list. Below 1024 px the list and the medicine are two views (specs/066 5.2), so nothing is open to begin with. */
async function openMedicine(page: Page, name: string) {
  await section(page).getByRole('region', { name: 'Medicine list' }).getByRole('button', { name }).click();
  const medicine = section(page).getByRole('article', { name });
  await expect(medicine).toBeVisible();
  return medicine;
}

/** WCAG 2.0/2.1 A and AA violations inside the genomic profile section only, colour contrast included. */
async function sectionViolations(page: Page, selector = 'section[aria-labelledby="genomic-profile-heading"]') {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async (sel) => {
    const target = document.querySelector(sel)!;
    // Measure the settled colors: a tab that was just left fades for 120 ms, and its text is unreadable partway through.
    target.getBoundingClientRect();
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
    // @ts-expect-error axe is injected into the page above
    const results = await window.axe.run(target, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return results.violations.map((v: { id: string; nodes: unknown[] }) => `${v.id} (${v.nodes.length})`);
  }, selector);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the genomic profile reads at this width in the ${colorScheme} theme: no sideways scroll, no WCAG A/AA violation`, async ({ page }) => {
    await openProfile(page, colorScheme);
    await openMedicine(page, 'simvastatin');
    await section(page).getByRole('button', { name: 'Why, and the evidence' }).click();
    await expect(section(page).getByRole('heading', { name: 'The evidence' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await sectionViolations(page)).toEqual([]);
  });
}

test('every control in the genomic profile is a 44 px target, and its headings go down one level at a time', async ({ page }) => {
  await openProfile(page, 'light');
  await openMedicine(page, 'simvastatin');
  await section(page).getByRole('button', { name: 'Why, and the evidence' }).click();
  const small = await section(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('a, button, input, select')]
      .map((el) => ({ el, rect: el.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0 && rect.height < 43.5)
      .map(({ el, rect }) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(rect.height)}px`),
  );
  expect(small).toEqual([]);
  const levels = await section(page).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].filter((el) => el.getClientRects().length > 0).map((el) => Number(el.tagName[1])),
  );
  expect(levels[0]).toBe(2);
  for (let i = 1; i < levels.length; i++) expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(1);
});

test('by keyboard: open the evidence, a glossary word and the list of words, and Escape returns to where you were', async ({ page }) => {
  await openProfile(page, 'light');
  const profile = section(page);
  await openMedicine(page, 'simvastatin');
  const open = profile.getByRole('button', { name: 'Why, and the evidence' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(profile.getByRole('heading', { name: 'The evidence' })).toBeVisible();

  const word = profile.getByRole('article', { name: 'simvastatin' }).getByRole('button', { name: 'Poor Metabolizer' });
  await word.focus();
  await page.keyboard.press('Enter');
  const drawer = page.locator('#genomic-glossary');
  await expect(drawer.getByRole('heading', { name: 'Poor Metabolizer' })).toBeFocused();
  await expect(drawer.getByText('Reviewed and signed by Jan, Founder / Pharmacist, on 2026-12-14.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();
  await expect(word).toBeFocused();

  const words = profile.getByRole('button', { name: 'Words used here' });
  await words.focus();
  await page.keyboard.press('Enter');
  await expect(drawer.getByRole('button', { name: 'Phenoconversion' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(words).toBeFocused();
});

test('"Record a decision" opens the result in the results list, and the row says the guidance is real CPIC wording', async ({ page }) => {
  await openProfile(page, 'light');
  const row = await openMedicine(page, 'simvastatin');
  await expect(row.getByText('Real CPIC guideline wording. Fictional patient. Not approved for clinical use.')).toBeVisible();
  await row.getByRole('button', { name: 'Why, and the evidence' }).click();
  // The medicine offers "Record a decision" twice: on layer 1 and under the evidence. This test follows the one under the
  // evidence, so scope to the layers the button just opened.
  await row.locator('div[id$="-layers"]').getByRole('link', { name: 'Record a decision on this result' }).click();
  await expect(page).toHaveURL(new RegExp(`\\?result=${RESULT}$`));
  await expect(page.getByRole('region', { name: 'Recorded results' })).toBeVisible();
});

test('the class comparison, the sandbox, the exports, Genes and Lab open with no sideways scroll and no WCAG A/AA violation (Specs 056, 058, 060, 066)', async ({ page }) => {
  await openProfile(page, 'light');
  const profile = section(page);
  await profile.getByRole('button', { name: 'By clinical class' }).click();
  await expect(profile.getByRole('heading', { name: 'Compare medications by clinical class' })).toBeVisible();
  await expect(profile.getByRole('article', { name: 'rosuvastatin' })).toContainText('Not evaluated in stored reports');
  expect(await sideways(page)).toBe(false);
  expect(await sectionViolations(page)).toEqual([]);

  // Exact: the open medicine's "Simulate stopping this" button also names the sandbox, and on a wide screen a medicine is open from the start.
  await profile.getByRole('button', { name: 'What-if sandbox (simulation)', exact: true }).click();
  await expect(profile.getByRole('heading', { name: 'Phenoconversion what-if sandbox' })).toBeVisible();
  expect(await sideways(page)).toBe(false);
  expect(await sectionViolations(page)).toEqual([]);

  // Spec 060: the prescriber summary and the wallet card, from the one Export menu. The open menu stays inside the window at both widths.
  const exports = page.getByRole('button', { name: 'Export', exact: true });
  await exports.click();
  const choice = page.getByRole('button', { name: 'Copy SBAR summary & patient wallet card' });
  const box = (await choice.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await choice.click();
  await expect(page.getByRole('heading', { name: 'SBAR summary & patient wallet card' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Patient PGx wallet card' })).toBeVisible();
  expect(await sideways(page)).toBe(false);
  expect(await sectionViolations(page, 'main')).toEqual([]);

  await page.getByRole('tab', { name: 'Genes' }).click();
  await expect(page.getByRole('heading', { name: 'Panel coverage summary' })).toBeVisible();
  expect(await sideways(page)).toBe(false);
  expect(await sectionViolations(page, 'main')).toEqual([]);

  // Spec 058: PGx lab orders and the structured ingestion workbench.
  await page.getByRole('tab', { name: 'Lab' }).click();
  const labOrders = page.getByRole('region', { name: 'PGx lab orders' });
  await expect(labOrders).toBeVisible();
  await labOrders.getByRole('button', { name: 'Ingest structured result' }).click();
  await expect(labOrders.getByRole('heading', { name: 'Structured result ingestion workbench' })).toBeVisible();
  expect(await sideways(page)).toBe(false);
  expect(await sectionViolations(page, 'section[aria-labelledby="patient-lab-orders-heading"]')).toEqual([]);
});

// Specs/066 A7: the busiest patient the page is meant for, at both widths, in both themes, by keyboard.
const twentyMedicines = (patientId: string): Profile => {
  const one = profileFor(patientId);
  const [first] = one.medications;
  const outcomes = [
    { word: 'review', outcome: 'shown' },
    { word: 'held', outcome: 'held' },
    { word: 'no-recommendation', outcome: 'no-published-recommendation' },
    { word: 'no-guideline-loaded', outcome: null },
  ];
  return {
    ...one,
    classComparisons: [],
    medications: Array.from({ length: 20 }, (_, i) => {
      const { word, outcome } = outcomes[i % 4]!;
      return {
        ...first!,
        rxcui: String(50000 + i),
        name: `syn-medicine-${String(i + 1).padStart(2, '0')}`,
        word,
        knowledgeChanged: i === 0,
        results: outcome
          ? [
              {
                ...first!.results[0]!,
                resultId: `55555555-5555-4555-8555-5555555557${String(i).padStart(2, '0')}`,
                outcome,
                ...(outcome === 'shown' ? {} : { strength: null as unknown as string, recommendationText: null as unknown as string }),
              },
            ]
          : [],
      };
    }),
  };
};

for (const colorScheme of ['light', 'dark'] as const) {
  test(`twenty medicines in the ${colorScheme} theme: what matters shows before any is opened, one opens by keyboard, no sideways scroll, no WCAG A/AA violation`, async ({
    page,
  }, info) => {
    await openProfile(page, colorScheme, twentyMedicines, '5 of 20 current medications have guidance to review');
    const list = section(page).getByRole('region', { name: 'Medicine list' });
    for (const name of ['Recommendation', 'On hold: needs review', 'The guideline gives no recommendation for this case', 'No guideline for 5 drugs'])
      await expect(list.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(list.getByText('This does not mean it is safe.')).toBeVisible();
    await expect(list.getByRole('button', { name: 'syn-medicine-01' })).toContainText('Guidelines changed.');
    expect(await sideways(page)).toBe(false);
    expect(await sectionViolations(page, 'main')).toEqual([]);
    await page.screenshot({ path: `test-results/patient-page/twenty-${colorScheme}-${info.project.name}.png`, fullPage: true });

    const row = list.getByRole('button', { name: 'syn-medicine-05' });
    await row.focus();
    await page.keyboard.press('Enter');
    const medicine = section(page).getByRole('article', { name: 'syn-medicine-05' });
    await expect(medicine).toBeVisible();
    expect(await sideways(page)).toBe(false);
    expect(await sectionViolations(page, 'main')).toEqual([]);
    await page.screenshot({ path: `test-results/patient-page/medicine-${colorScheme}-${info.project.name}.png`, fullPage: true });
    const back = section(page).getByRole('button', { name: 'All medications' });
    if (page.viewportSize()!.width < 1024) {
      // One view at a time: focus goes to the medicine, and back to its row.
      await expect(medicine.getByRole('heading', { name: 'syn-medicine-05' })).toBeFocused();
      await expect(list).toBeHidden();
      await back.click();
      await expect(row).toBeFocused();
    } else {
      await expect(list).toBeVisible();
      await expect(back).toBeHidden();
    }
    expect(page.url()).not.toContain('syn-medicine');
  });
}

test('Review next navigates within pending medications without recording decisions or changing the address', async ({ page }, info) => {
  let patientId = '';
  await page.route('**/api/v1/evaluations?*', async (route) => {
    const results = twentyMedicines(patientId).medications.flatMap((medicine) =>
      medicine.results.filter((result) => result.outcome === 'shown').map((result) => ({ id: result.resultId, drug: medicine.name })),
    );
    const data = [
      {
        id: EVALUATION,
        reportId: REPORT,
        patientId,
        captureId: null,
        acceptance: null,
        disposition: 'evaluated',
        holdCode: null,
        hold: null,
        knowledgeSetId: 'a'.repeat(64),
        engineVersion: 'sha256-abcdef012345',
        scope: 'synthetic-structured-assessment',
        clinicalUse: 'not-approved',
        state: 'active',
        supersededBy: null,
        current: true,
        geneStates: [],
        corrections: [],
        advisory: { activeDisputes: 0, patientLink: 'verified', knowledge: { evaluatedWith: 'set', loadedNow: 'set', status: 'same' } },
        actionable: false,
        createdAt: '2026-11-04T12:00:00.000Z',
        results: results.map((item, ordinal) => ({
          ...item,
          ordinal,
          genes: ['GENEA'],
          outcome: 'shown',
          reasonCode: null,
          strength: 'Strong',
          citation: null,
          recommendationText: '[Synthetic recommendation text]',
          implication: null,
          geneEvidence: null,
        })),
      },
    ];
    await route.fulfill({ json: { data, meta: { page: 1, pageSize: 10, total: 1, totalPages: 1 } } });
  });
  await page.route('**/api/v1/evaluation-results/*/clinician-decisions', async (route) => {
    const resultId = new URL(route.request().url()).pathname.split('/').at(-2)!;
    await route.fulfill({
      json: {
        resultId,
        evaluationId: EVALUATION,
        patientId,
        basis: ['active'],
        headEntryId: null,
        currentDecisionId: null,
        entries: [],
        clinicalUse: 'not-approved',
        actionable: false,
      },
    });
  });
  await openProfile(
    page,
    'light',
    (id) => {
      patientId = id;
      return twentyMedicines(id);
    },
    '5 of 20 current medications have guidance to review',
  );
  const root = section(page);
  const next = root.getByRole('button', { name: 'Review next' });
  await expect(next).toBeEnabled();
  const url = page.url();
  const writes: string[] = [];
  page.on('request', (req) => {
    if (!['OPTIONS', 'HEAD', 'GET'].includes(req.method())) writes.push(req.method());
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('review.png') });
  await openMedicine(page, 'syn-medicine-01');
  await next.press('Enter');
  await expect(root.getByRole('heading', { name: 'syn-medicine-05' })).toBeFocused();
  await expect(root.getByRole('link', { name: /Record a decision/ })).toBeVisible();
  expect(await sideways(page)).toBe(false);
  expect(await sectionViolations(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('next.png') });
  await next.click();
  await expect(root.getByRole('heading', { name: 'syn-medicine-09' })).toBeFocused();
  if (page.viewportSize()!.width < 1024) {
    await root.getByRole('button', { name: 'All medications', exact: true }).click();
    await expect(root.getByRole('button', { name: /^syn-medicine-09/ })).toBeFocused();
  }
  await root.getByLabel('Filter medications').selectOption('held');
  await expect(next).toHaveCount(0);
  await root.getByRole('searchbox', { name: 'Find medication' }).fill('medicine-10');
  await expect(root.getByRole('button', { name: 'syn-medicine-10', exact: true })).toBeVisible();
  await root.getByRole('button', { name: 'Clear filters' }).click();
  await expect(root.getByText('5 pending')).toBeVisible();
  expect(page.url()).toBe(url);
  expect(writes).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`prescribing review in ${theme}: optional checks do not write, hide evidence or block the original decision`, async ({ page }) => {
    await openProfile(page, theme);
    const medicine = await openMedicine(page, 'simvastatin');
    const url = page.url();
    const writes: string[] = [];
    page.on('request', (r) => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(r.method())) writes.push(r.method());
    });
    const open = medicine.getByRole('button', { name: 'Compare alternatives' });
    await open.press('Enter');
    const panel = section(page).getByRole('region', { name: 'Prescribing review' });
    await expect(panel.getByRole('heading', { name: 'Prescribing review' })).toBeFocused();
    const record = panel.getByRole('link', { name: /Record a decision/ });
    await expect(record).toHaveAttribute('href', new RegExp(`\\?result=${RESULT}$`));
    await panel.getByRole('button', { name: /rosuvastatin/ }).click();
    await expect(panel.getByText('Not evaluated in stored reports')).toBeVisible();
    await expect(panel.getByText(/Missing or unresolved gene findings: ABCG2/)).toBeVisible();
    await panel.getByRole('checkbox', { name: /Indication/ }).check();
    await expect(panel.getByText('1 of 4 reviewed')).toBeVisible();
    await panel.screenshot({ path: test.info().outputPath(`compare-${theme}.png`) });
    const details = panel.getByText('What to check');
    const advice = panel.getByText(/Confirm the reason for considering rosuvastatin/);
    await expect(advice).toBeHidden();
    await details.press('Enter');
    await expect(advice).toBeVisible();
    expect(await sideways(page)).toBe(false);
    await details.press('Enter');
    await expect(advice).toBeHidden();
    await expect(panel.getByRole('checkbox', { name: /Indication/ })).toBeChecked();
    await panel.getByRole('button', { name: 'Why, and the evidence' }).click();
    await expect(panel.getByText('Table 2, Synthetic Poor')).toBeVisible();
    expect(await sideways(page)).toBe(false);
    expect(await sectionViolations(page)).toEqual([]);
    await panel.getByRole('button', { name: 'Back to medication' }).click();
    await expect(open).toBeFocused();
    await open.click();
    await expect(panel.getByText('0 of 4 reviewed')).toBeVisible();
    expect(page.url()).toBe(url);
    expect(writes).toEqual([]);
    await record.click();
    await expect(page).toHaveURL(new RegExp(`\\?result=${RESULT}$`));
    await expect(page.getByRole('region', { name: 'Recorded results' })).toBeVisible();
    expect(writes).toEqual([]);
  });
}
