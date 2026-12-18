import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const ROUTES = [
  '', 'kvstore', 'database', 'filebucket', 'auth', 'compute', 'asyncjob', 'cronjob', 'agent', 'knowledgebase',
  'realtime', 'email', 'appsetting', 'secret', 'logger', 'metrics', 'tracer', 'dashboard', 'hosting', 'pipeline', 'core',
] as const;

/** Collects uncaught page errors and console errors so a test can assert there were none. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Opens a page with the given UI language already chosen (the app keeps it in localStorage). */
export async function openIn(page: Page, locale: string, route: string) {
  await page.addInitScript((l) => localStorage.setItem('blocks-cafe.locale', l), locale);
  await page.goto(`/#/${route}`);
  await expect(page.locator('main.content h1, main.content h2').first()).toBeVisible();
}

/** Switches the UI language with the selector in the header, as a user would. */
export async function switchLanguage(page: Page, locale: string) {
  await page.locator('.lang select').selectOption(locale);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

/** The confirmation code the local Auth block wrote for the last sign-up. */
export function lastAuthCode(): string {
  return JSON.parse(readFileSync('.cdk-blocks/local/data/cafe-auth/last-code.json', 'utf-8')).code;
}

/** Signs up a new user through the Authenticator on the current page and waits until signed in. */
export async function signUp(page: Page): Promise<string> {
  const email = `ui-${Date.now().toString(36)}@example.com`;
  const form = page.locator('[data-testid=authenticator-action-signUp]');
  // The sign-in form shows first; the link below it switches to the create-account form.
  if (!(await form.isVisible())) await page.getByTestId('signin-to-signUp').first().click();
  await form.locator('input[name=username]').fill(email);
  await form.locator('input[name=password]').fill('TestPass123!');
  await form.locator('button[type=submit]').click();
  const code = page.locator('input[name=code]');
  await expect(code).toBeVisible();
  await code.fill(lastAuthCode());
  await page.locator('[data-testid=authenticator-submit]').first().click();
  await expect(page.getByText(email).first()).toBeVisible();
  return email;
}

/** Signs up a new user and joins the "staff" group with the local-only button on the Auth page. */
export async function signUpAsStaff(page: Page): Promise<string> {
  await page.goto('/#/auth');
  const email = await signUp(page);
  await page.getByRole('button', { name: /^Join the "staff" group|「staff」グループに参加/ }).click();
  await expect(page.getByLabel('OK')).toBeVisible();
  return email;
}
