import { expect, type Browser, type Page } from '@playwright/test';
import path from 'node:path';

export const PASSWORD = 'Balligh@2026';
// Tests run from the project root (where playwright.config.ts is).
export const PHOTO = path.resolve('e2e', 'fixtures', 'problem.jpg');

export const USERS = {
  citizen: 'citizen@balligh.test',
  reviewer: 'reviewer@balligh.test',
  orgAdmin: 'org@balligh.test',
  admin: 'admin@balligh.test',
} as const;

/** Signs in through the real login form and waits for the signed-in area. */
export async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await expect(page).toHaveURL(/\/app/);
}

/** A separate browser session (its own cookies), signed in as someone else. */
export async function asUser(browser: Browser, email: string, opts: { geolocation?: { latitude: number; longitude: number; accuracy?: number } } = {}) {
  const context = await browser.newContext({
    locale: 'ar',
    timezoneId: 'Asia/Gaza',
    ...(opts.geolocation ? { geolocation: opts.geolocation, permissions: ['geolocation'] } : {}),
  });
  const page = await context.newPage();
  await login(page, email);
  return { context, page };
}
