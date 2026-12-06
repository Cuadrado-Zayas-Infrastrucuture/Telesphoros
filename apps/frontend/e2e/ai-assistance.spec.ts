import { expect, test, type Page } from '@playwright/test';
import { axeViolations, openWorkspaceNavigation, signInAs } from './helpers';

// Spec 053 slice C1b: Help, made the AI assistance page (AI-D1), in a real browser, at the two widths every browser test runs at (375 and 1280
// px), light and dark, by keyboard. It reads only the bundled articles, so the real e2e app is enough: nothing is served from a fixture.
// Carried over from the help panel's cases (spec 051 slice H2, spec 053 slice C1, UI slice 3).

const assistanceLink = (page: Page) => page.getByRole('navigation', { name: 'Primary', exact: true }).getByRole('link', { name: 'AI assistance', exact: true });
const main = (page: Page) => page.getByRole('main');
const box = (page: Page) => main(page).getByRole('textbox', { name: 'Ask AI assistance', exact: true });
const conversation = (page: Page) => main(page).getByRole('log', { name: 'Conversation with AI assistance' });
const answers = (page: Page) => conversation(page).getByRole('listitem', { name: 'AI assistance', exact: true });

/** Signs in at `start`, then opens AI assistance from the sidebar, as a person would. */
async function openAssistance(page: Page, colorScheme: 'light' | 'dark', start = '/workspace', heading = 'Your worklist') {
  await page.emulateMedia({ colorScheme });
  await signInAs(page, 'alice', start);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await openWorkspaceNavigation(page);
  await assistanceLink(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'AI assistance', exact: true })).toBeVisible();
}

async function ask(page: Page, question: string) {
  const before = await answers(page).count();
  await box(page).fill(question);
  await box(page).press('Enter');
  await expect(answers(page)).toHaveCount(before + 1);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`AI assistance opens as a page in the ${colorScheme} theme: its questions and articles, a sourced answer, no sideways scroll, no WCAG A/AA violation`, async ({ page }) => {
    await openAssistance(page, colorScheme);
    // Spec 053 C1c section 8: the page's questions first, then its articles behind "More for this page".
    const forThisPage = main(page).getByRole('region', { name: 'For this page', exact: true });
    await expect(forThisPage.getByRole('button', { name: 'What does a held result mean?', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    await forThisPage.getByRole('button', { name: 'More for this page', exact: true }).click();
    await expect(forThisPage.getByRole('button', { name: 'What the home page shows', exact: true })).toBeFocused();
    await forThisPage.getByRole('button', { name: 'What does a held result mean?', exact: true }).click();
    await expect(answers(page).last().getByRole('article', { name: 'From: What a held result means' })).toBeVisible();
    await expect(answers(page).last().getByText('Draft: not yet reviewed by a pharmacist.')).toBeVisible();
    await expect(answers(page).last().getByText('From the reviewed help articles', { exact: true })).toBeVisible();
    await ask(page, 'zebra');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });
}

test('every control on the page is a 44 px target, before and after an answer', async ({ page }) => {
  await openAssistance(page, 'light');
  const small = () =>
    main(page).evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>('a, button, input')]
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0 && rect.height < 43.5)
        .map(({ el, rect }) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(rect.height)}px`),
    );
  expect(await small()).toEqual([]);
  await ask(page, 'overdue follow-up reminder');
  await expect(answers(page).last().getByRole('link', { name: 'Open Follow-ups' })).toBeVisible();
  await ask(page, 'zebra');
  expect(await small()).toEqual([]);
});

test('from the Reports page: its questions, an answer by keyboard, back to Reports, and the conversation is still there when it is opened again', async ({ page }) => {
  await openAssistance(page, 'light', '/reports', 'Reports');
  await expect(main(page).getByRole('button', { name: 'What can each role do?' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/assistant');
  expect(new URL(page.url()).search).toBe('');
  await box(page).focus();
  await page.keyboard.type('held result');
  await page.keyboard.press('Enter');
  await expect(answers(page).last().getByRole('article', { name: 'From: What a held result means' })).toBeVisible();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveValue('');
  await main(page).getByRole('link', { name: 'Back to Reports', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
  // Opened again in the same session, the in-memory conversation is still there until it is cleared (UI slice 3).
  await openWorkspaceNavigation(page);
  await assistanceLink(page).click();
  await expect(conversation(page)).toHaveCount(1);
  await expect(answers(page).last().getByRole('article', { name: 'From: What a held result means' })).toBeVisible();
  await main(page).getByRole('button', { name: 'Clear conversation', exact: true }).click();
  await expect(conversation(page)).toHaveCount(0);
});

test('a question about a patient is refused before any search, and nothing is sent while asking', async ({ page }) => {
  await openAssistance(page, 'light');
  const requests: string[] = [];
  // Only calls to the API count: the page's code is already loaded, and nothing typed may leave the browser.
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url());
  });
  await ask(page, 'can my patient take clopidogrel');
  await expect(answers(page).last()).toContainText('It does not answer questions about a patient.');
  await expect(answers(page).last().getByRole('article')).toHaveCount(0);
  await ask(page, 'held result');
  expect(requests).toEqual([]);
});

test('at 375 px, three exchanges: the newest answer is in view, the box stays in view, and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openAssistance(page, 'light');
  await ask(page, 'what is a held result');
  await ask(page, 'overdue follow-up reminder');
  await ask(page, 'how do I add a patient');
  await expect(answers(page).last().getByRole('heading', { level: 3 })).toBeInViewport();
  await expect(box(page)).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
