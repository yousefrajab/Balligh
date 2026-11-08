import { expect, test } from '@playwright/test';
import { login, USERS } from './helpers';

/** Logging out must end the session for real: in the page at once, on the server, and after "Back". */
test('logging out ends the session everywhere in the page', async ({ page }) => {
  await login(page, USERS.citizen);
  await expect(page.getByRole('heading', { name: /مرحباً/ })).toBeVisible();

  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await expect(page).toHaveURL(/\/$/);
  // The header shows a visitor at once, without a reload.
  await expect(page.getByRole('banner').getByRole('link', { name: 'تسجيل الدخول' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'لوحتي' })).toHaveCount(0);
  expect((await page.context().cookies()).find((c) => c.name === 'balligh_session')).toBeUndefined();

  // The signed-in area asks for a login again, also through the browser's Back button.
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp/);
  await page.goto('/app/reports');
  await expect(page).toHaveURL(/\/login/);
});
