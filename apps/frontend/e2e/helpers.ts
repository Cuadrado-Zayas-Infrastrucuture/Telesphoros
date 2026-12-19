import { createRequire } from 'node:module';
import { expect, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);

export type Persona = 'alice' | 'bob' | 'carol' | 'dave' | 'gina' | 'hal';
export const ROLE: Record<Persona, string> = { alice: 'clinician', bob: 'reader', carol: 'admin', dave: 'no role', gina: 'reviewer', hal: 'clinician and reviewer' };

/**
 * Signs in exactly as a person would: open a protected page, get sent to sign in, click through to the
 * identity provider, pick an account there, and come back to the page they wanted.
 */
export async function signInAs(page: Page, persona: Persona, path = '/reports/upload', consent: 'preferences' | 'necessary' | 'unanswered' = 'preferences') {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  // Existing flows model a visitor's explicit choice; consent tests can leave the first-visit bar unanswered.
  if (consent !== 'unanswered') {
    const choice = page.getByRole('button', { name: consent === 'preferences' ? 'Allow preferences' : 'Use necessary only', exact: true });
    if (await choice.count()) await choice.click();
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: new RegExp(`Sign in as ${persona}\\b`) }).click();
  await page.waitForURL(`**${path}`);
}

/**
 * After a product sign-out, wait until the next whole second before signing in as the same person.
 * The API refuses a token issued in the same second as the sign-out (`issuedAt <= tokensValidAfter`, whole seconds), so a fast re-sign-in
 * is rejected and the page stays on /auth/callback. Real sign-out reaching the server (AUTH-03) made this visible; do not shorten it.
 */
export async function waitPastSignOutSecond(page: Page) {
  await page.waitForTimeout(1100);
}

/** A JWT-shaped string: three base64url parts, the first starting like a JSON header. */
export const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/;


/** Create synthetic fixture data through the authenticated API; the product itself never creates patients. */
export async function signInWithPatient(page: Page) {
  const me = page.waitForResponse(response => response.url().endsWith('/api/v1/me'));
  await signInAs(page, 'alice');
  const authenticated = await me;
  const api = new URL(authenticated.url()).origin;
  const headers = { Authorization: authenticated.request().headers().authorization! };
  const created = await page.request.post(`${api}/api/v1/patients`, { headers, data: { label: `SYN-${crypto.randomUUID()}` } });
  expect(created.status()).toBe(201);
  const patient = await created.json() as { id: string; label: string };
  await page.getByRole('button', { name: 'Refresh patients' }).click();
  for (let attempts = 0; attempts < 100; attempts++) {
    await expect(page.getByRole('button', { name: 'Refresh patients' })).toBeEnabled();
    if (await page.getByRole('option', { name: patient.label, exact: true }).count()) return { ...patient, api, headers };
    const next = page.getByRole('button', { name: 'Next patients' });
    if (!(await next.count()) || !(await next.isEnabled())) break;
    await next.click();
  }
  throw new Error('Synthetic patient fixture was not listed within the bounded test pages.');
}

/** Selects a real synthetic fixture from independently bounded patient-option pages. */
export async function selectReportsPatient(page: Page, fixture: { id: string; label: string }) {
  const refresh = page.getByRole('button', { name: 'Refresh patient options', exact: true });
  await expect(refresh).toHaveAttribute('aria-disabled', 'false'); await refresh.click();
  for (let attempt = 0; attempt < 100; attempt++) {
    await expect(refresh).toHaveAttribute('aria-disabled', 'false');
    if (await page.getByRole('option', { name: fixture.label, exact: true }).count()) {
      await page.getByLabel('Filter by patient').selectOption(fixture.id); return;
    }
    const next = page.getByRole('button', { name: 'Next patient page', exact: true });
    if (!(await next.count()) || await next.getAttribute('aria-disabled') === 'true') break;
    await next.click();
  }
  throw new Error('Synthetic report patient was not listed within bounded option pages.');
}

/** Open the compact workspace menu before using a sidebar item on mobile. */
export async function openWorkspaceNavigation(page: Page) {
  // Every destination is a page (specs/041 C1, C2; spec 052 RC-3: Settings and Attach a report too), so the sidebar is usable on each.
  // The URL can change before React commits the signed-in workspace shell.
  // isVisible() does not wait: checking it first can silently skip the mobile menu.
  const workspaceRoute = /^\/(?:reports(?:\/|$)|local-|workspace(?:\/|$))/.test(new URL(page.url()).pathname);
  await expect(workspaceRoute ? page.locator('header.workspace-navigation') : page.getByRole('banner')).toBeVisible();
  const menu = page.getByRole('button', { name: 'Workspace navigation', exact: true });
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') !== 'true') await menu.click();
  await expect(page.getByRole('navigation', { name: 'Primary', exact: true })).toBeVisible();
}

/** Opens the account menu at the sidebar's foot (specs/034 D4), which holds Settings and Sign out; on a phone the menu button opens first. */
export async function openAccountMenu(page: Page) {
  await openWorkspaceNavigation(page);
  const account = page.locator('header.workspace-navigation').getByRole('button', { name: /^Account, / });
  if ((await account.getAttribute('aria-expanded')) !== 'true') await account.click();
  await expect(page.locator('#workspace-account-menu')).toBeVisible();
}

/** Signs out from the account menu (specs/034 D4). */
export async function signOutFromSidebar(page: Page) {
  await openAccountMenu(page);
  await page.locator('#workspace-account-menu').getByRole('button', { name: 'Sign out', exact: true }).click();
}

/** The Patients page, through the sidebar (specs/034 D2): the patient list and, for writer roles, Add patient. */
export async function openPatients(page: Page) {
  await openWorkspaceNavigation(page);
  await page.getByRole('navigation', { name: 'Primary', exact: true }).getByRole('link', { name: 'Patients', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Patients' })).toBeVisible();
}

/** WCAG 2.0/2.1 A and AA violations on the current page, colour contrast included, as "rule (count)" strings. */
export async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    // A colour still changing would be measured halfway. Two frames let a change that was just asked for begin; then everything that ends by itself
    // is waited for. Endless animations and scroll-linked ones never finish, so they are left out.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    );
    // @ts-expect-error axe is injected into the page above
    const results = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return results.violations.map((v: { id: string; nodes: unknown[] }) => `${v.id} (${v.nodes.length})`);
  });
}
